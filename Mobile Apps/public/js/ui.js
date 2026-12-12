import {
  formatIDR, formatIDRShort, formatUSD, parseSmartInput,
  computeCashflowMetrics, computePortfolio, computeMacroAnalysis
} from './engine.js';
import {
  getState, saveState, pushUndo, popUndo, resetAllData, restoreFromBackupJson,
  applyAutoDeletePolicy, syncLiveFxIfOnline, syncAssetPricesAndAnalyze, autoDailySyncIfDue, lookupLivePrice
} from './store.js';
import { makeQrSvg } from './qr.js';

// Register Offline-First Service Worker (post-load so Frame 1 stays < 30ms)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

const I18N = {
  ID: {
    navHome: 'Beranda', navInvest: 'Tabungan', navMacro: 'Saran',
    safeDaily: 'Aman Hari Ini', cash: 'Kas', ccDue: 'CC (s/d Tgl 5)',
    payCC: 'Bayar', save: 'Simpan', requiredHint: 'Ketik angka lalu Simpan',
    recent: 'TERBARU', noPreset: 'Catatan'
  },
  EN: {
    navHome: 'Home', navInvest: 'Savings', navMacro: 'Advice',
    safeDaily: 'Safe Today', cash: 'Cash', ccDue: 'CC (by 5th)',
    payCC: 'Pay', save: 'Save', requiredHint: 'Type amount then Save',
    recent: 'RECENT', noPreset: 'Entry'
  }
};

const ui = {
  activeTab: 'home',
  entryType: 'OUTFLOW',
  selectedPreset: '',
  cicilan: 1,
  editingTxId: null,
  editingInvId: null,
  editingGaji: false,
  txFilter: 'ALL',
  txSearch: '',
  txGroupByDate: true,
  show7dChart: false,
  showSettings: false,
  multiSelectMode: false,
  selectedTxIds: new Set(),
  pendingConfirmAction: null,
  assetFilter: 'ALL',
  addAssetType: 'GOLD',
  liveLookupTimer: null,
  liveLookupPrice: null,
  lastTabInvestSyncAt: 0,
  assetGroupMode: 'ASSET', // ASSET | DATE | BANK
  spendTab: 'MONTH',
  toastTimer: null
};

const $ = (id) => document.getElementById(id);

function t(key) {
  const lang = getState().settings.language || 'ID';
  return (I18N[lang] && I18N[lang][key]) || key;
}

function showToast(msg, canUndo = true) {
  const toast = $('undoToast');
  $('toastMsg').textContent = msg;
  $('btnUndo').classList.toggle('hidden', !canUndo);
  toast.classList.remove('hidden');
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
}

function askDeleteConfirm(title, body, onConfirm, okLabel = 'Ya, Hapus', okClass = 'btn-danger-sm') {
  $('confirmTitle').textContent = title;
  $('confirmBody').textContent = body;
  const okBtn = $('btnConfirmOk');
  okBtn.textContent = okLabel;
  okBtn.className = okClass;
  okBtn.style.flex = '1';
  ui.pendingConfirmAction = onConfirm;
  $('confirmModal').classList.remove('hidden');
}

function revertCCPayment(st, ccPayTx) {
  if (!ccPayTx) return;
  pushUndo('Batal Lunas CC');
  const ids = Array.isArray(ccPayTx.settled_tx_ids) && ccPayTx.settled_tx_ids.length
    ? new Set(ccPayTx.settled_tx_ids)
    : null;

  st.transactions.forEach((tx) => {
    if (tx.type === 'OUTFLOW' && tx.payment_method === 'CREDIT_CARD' && tx.cc_paid) {
      if (!ids || ids.has(tx.id)) tx.cc_paid = false;
    }
  });
  st.transactions = st.transactions.filter((tx) => tx.id !== ccPayTx.id);
  renderAll();
  showToast('Tagihan CC dikembalikan ke Belum Bayar');
}

function getFilteredTransactions(st) {
  const q = (ui.txSearch || '').trim().toLowerCase();
  return st.transactions.filter((tx) => {
    if (ui.txFilter === 'CC' && !(tx.payment_method === 'CREDIT_CARD' || tx.type === 'CC_PAY')) return false;
    if (ui.txFilter !== 'ALL' && ui.txFilter !== 'CC' && tx.type !== ui.txFilter) return false;
    if (q) {
      const hay = `${tx.category || ''} ${tx.note || ''} ${tx.payment_method || ''} ${tx.amount_idr || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

// =========================================================================
// CALM INTERACTIVE NOTIFICATIONS (Non-Intrusive, Snoozeable, Zero Spam)
// =========================================================================
function buildCalmNotifications(st, cf, pf) {
  if (st.settings.notificationMode === 'OFF') return [];
  const now = Date.now();
  const snoozed = st.settings.snoozedUntil || {};
  const dismissed = new Set(st.settings.dismissedIds || []);
  const blur = !!st.settings.privacyBlur;
  const items = [];

  // 1. CC Date-5 Interactive Reminder (Calm: Snooze 1d or Mark Paid)
  if (cf.ccPending > 0 && !(snoozed['cc-due'] > now)) {
    items.push({
      id: 'cc-due',
      icon: '💳',
      tone: cf.ccShortage > 0 ? 'bad' : 'warn',
      title: cf.ccShortage > 0 ? 'Kas Kurang untuk CC (<Tgl 5)' : 'Pengingat Tenang CC (<Tgl 5)',
      body: `Tagihan ${formatIDRShort(cf.ccPending, blur)}${cf.ccDaysLeft != null ? ` · ${cf.ccDaysLeft} hari lagi` : ''}.`,
      actions: [
        { label: '✓ Sudah Bayar', act: 'notif-pay-cc', primary: true },
        { label: '⏰ Tunda 1 Hari', act: 'notif-snooze', id: 'cc-due' }
      ]
    });
  }

  // Only CC reminder in ESSENTIAL mode
  if (st.settings.notificationMode === 'ESSENTIAL') return items;

  // 2. Spending Pace Gentle Coaching
  if (cf.paceRatio > 1.1 && !dismissed.has('pace-high') && !(snoozed['pace-high'] > now)) {
    items.push({
      id: 'pace-high',
      icon: '🌿',
      tone: 'warn',
      title: 'Ritme Belanja Sedikit Cepat',
      body: `Aman harian sekarang ${formatIDRShort(cf.safeDailySpend, blur)}/hari agar tetap tenang sampai gajian.`,
      actions: [
        { label: 'Lihat Saran', act: 'notif-go-macro', primary: true },
        { label: 'Tutup', act: 'notif-dismiss', id: 'pace-high' }
      ]
    });
  }

  // 3. FX Rugi Gentle Heads-Up
  if (pf.portfolioFxIllusion && !dismissed.has('fx-check') && !(snoozed['fx-check'] > now)) {
    items.push({
      id: 'fx-check',
      icon: '💱',
      tone: 'info',
      title: 'Info Kurs USD/IDR',
      body: 'Tabungan untung di Rupiah, sedikit tergerus di Dollar. Cek porsi USD/Emas saat santai.',
      actions: [
        { label: 'Buka Tabungan', act: 'notif-go-invest', primary: true },
        { label: 'Tutup', act: 'notif-dismiss', id: 'fx-check' }
      ]
    });
  }

  return items;
}

function renderNotifTray(st, cf, pf) {
  const items = buildCalmNotifications(st, cf, pf);
  $('notifDot').classList.toggle('hidden', items.length === 0);

  const tray = $('notifTray');
  if (tray.classList.contains('hidden')) return;

  const hr = new Date().getHours();
  const isQuiet = hr >= 21 || hr < 8;
  const modeLbl = st.settings.notificationMode === 'OFF' ? 'Senyap' : st.settings.notificationMode === 'ESSENTIAL' ? 'Penting Saja' : 'Tenang';

  tray.innerHTML = `
    <div class="flex-between">
      <strong class="small">🔔 Notifikasi (${modeLbl})</strong>
      <div style="display:flex;gap:6px;align-items:center">
        ${isQuiet ? '<span class="badge info">🌙 Jam Tenang</span>' : ''}
        <button class="link-pill" id="btnCycleNotifMode" type="button">Ubah Mode</button>
        <button class="link-pill" id="btnCloseNotif" type="button">Tutup</button>
      </div>
    </div>
    ${items.length ? items.map((n) => `
      <div class="notif-item">
        <div class="small"><strong>${n.icon} ${n.title}</strong></div>
        <div class="muted small mt6">${n.body}</div>
        <div class="notif-actions">
          ${n.actions.map((a) => `<button type="button" class="${a.primary ? 'btn-accent-sm' : 'btn-ghost-sm'}" data-notif-act="${a.act}" data-notif-id="${a.id || n.id}">${a.label}</button>`).join('')}
        </div>
      </div>
    `).join('') : `<div class="muted small mt8">✓ Semua beres — tidak ada notifikasi yang mengganggu.</div>`}
  `;
}

function applyThemeAndHeader() {
  const st = getState();
  document.documentElement.setAttribute('data-theme', st.settings.theme || 'dark');
  $('btnLang').textContent = st.settings.language || 'ID';
  $('btnBlur').classList.toggle('active', !!st.settings.privacyBlur);
  $('btnSaveEntry').textContent = t('save');
  $('txListTitle').textContent = t('recent');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });

  const online = navigator.onLine;
  $('netDot').classList.toggle('offline', !online);
  $('netBadge').textContent = `${online ? 'Live' : 'Offline'} · ${st.market.usdidr.toLocaleString('id-ID')}`;
}

function updateModeButton() {
  const mode = getState().settings.defaultInputMode;
  const map = { IDR_X1K: 'Rp x1rb', IDR_EXACT: 'Rp Penuh', USD: 'USD $' };
  $('btnCurrencyMode').textContent = map[mode] || 'Rp x1rb';
  $('nominalInput').placeholder = mode === 'IDR_EXACT'
    ? '50000 → Rp 50.000'
    : mode === 'USD'
      ? '10 → $10.00'
      : '45 → Rp 45.000 (atau Rp50000)';
}

function updateNominalPreview() {
  const st = getState();
  const raw = $('nominalInput').value;
  const parsed = parseSmartInput(raw, st.settings.defaultInputMode, st.market.usdidr);
  const saveBtn = $('btnSaveEntry');
  const prev = $('nominalPreview');

  if (!parsed.valid) {
    saveBtn.disabled = true;
    prev.innerHTML = `<span class="muted">${t('requiredHint')}</span>`;
    return null;
  }
  saveBtn.disabled = false;
  const tag = parsed.autoDetectedFull ? ' <span class="badge info">Auto Full IDR</span>' : '';
  const presetTag = ui.selectedPreset ? ` · <strong>${escapeHtml(ui.selectedPreset)}</strong>` : '';
  prev.innerHTML = `<span>⇒ <strong>${formatIDR(parsed.amount_idr)}</strong> (${formatUSD(parsed.amount_usd)})${tag}${presetTag}</span>`;
  return parsed;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatDateHeading(isoStr) {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return 'Tanggal Lain';
  const today = new Date();
  const keyD = d.toISOString().slice(0, 10);
  const keyT = today.toISOString().slice(0, 10);
  const keyY = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const full = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  if (keyD === keyT) return `Hari Ini · ${full}`;
  if (keyD === keyY) return `Kemarin · ${full}`;
  return full;
}

function formatShortDate(isoStr) {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

// =========================================================================
// RENDER PIPELINE (Optimistic, Leaf-Focused, Zero-Lag)
// =========================================================================
function renderAll() {
  const st = getState();
  const cf = computeCashflowMetrics(st);
  const pf = computePortfolio(st);
  const macro = computeMacroAnalysis(st, cf);
  saveState(cf, pf);

  applyThemeAndHeader();
  updateModeButton();
  renderNotifTray(st, cf, pf);
  renderHome(st, cf, pf);
  if (ui.activeTab === 'invest') renderInvest(st, pf, cf);
  if (ui.activeTab === 'macro') renderMacro(st, cf, pf, macro);
}

function renderHome(st, cf, pf) {
  const blur = !!st.settings.privacyBlur;
  const extraTag = cf.monthExtraInflow > 0 ? ` + ${formatIDRShort(cf.monthExtraInflow, blur)}` : '';
  const lastCCPay = st.transactions.find((tx) => tx.type === 'CC_PAY');

  $('homeSummaryCard').innerHTML = `
    <div class="hero-top" style="margin-bottom:10px;padding-bottom:10px">
      <div>
        <div class="hero-big-label">${t('safeDaily')}</div>
        <div class="hero-big-val ${blur ? 'blur-num' : ''}">${formatIDR(cf.safeDailySpend, blur)}</div>
        <div class="kpi-sub">Batas belanja hari ini agar cukup s/d gajian</div>
      </div>
      <span class="badge ${cf.paceRatio <= 1.05 ? 'good' : 'warn'}">${cf.paceRatio <= 1.05 ? '✓ Aman' : 'Hemat'} · ${cf.cycle.remainingDays}h</span>
    </div>
    <div class="hero-stats">
      <div>
        <span class="muted">${t('cash')}</span>
        <strong class="${blur ? 'blur-num' : ''}" style="margin-left:4px">${formatIDRShort(cf.liquidCash, blur)}</strong>
      </div>
      <div>
        <span class="muted">${t('ccDue')}</span>
        <strong class="${cf.ccPending > 0 ? 'warn' : 'good'} ${blur ? 'blur-num' : ''}" style="margin-left:4px">${formatIDRShort(cf.ccPending, blur)}</strong>
        ${cf.ccPending > 0
          ? `<button class="btn-pay" id="btnPayCC" style="min-height:24px;padding:2px 8px;margin-left:4px;font-size:11px">${t('payCC')}</button>`
          : (lastCCPay ? `<button class="link-pill" id="btnRevertLastCC" data-id="${lastCCPay.id}" style="margin-left:2px;font-size:11px">↩ Batal Lunas</button>` : '')}
      </div>
    </div>
    <div class="more-bar" style="margin-top:9px;padding-top:8px">
      <span class="small muted">Gaji Default: <strong class="${blur ? 'blur-num' : ''}" style="color:var(--text)">${formatIDRShort(cf.baseGaji, blur)}</strong>${extraTag} · Tgl ${st.settings.paydayDate}</span>
      <button class="link-pill" id="btnEditGaji" type="button">${ui.editingGaji ? 'Tutup' : '✎ Ubah Gaji'}</button>
    </div>
    ${ui.editingGaji ? `
      <div class="inline-edit" style="margin-top:8px;padding-top:8px">
        <input id="quickGajiInput" type="text" inputmode="decimal" value="${Math.round(cf.baseGaji / 1000)}" placeholder="Gaji (cth: 15000 = 15jt)">
        <input id="quickPaydayInput" type="number" min="1" max="28" value="${st.settings.paydayDate}" placeholder="Tgl Gajian">
        <button class="btn-accent-sm full" id="btnSaveQuickGaji" type="button">Simpan Gaji &amp; Hitung Ulang</button>
      </div>
    ` : ''}
  `;

  // Calm CC Date-5 Banner (Respects Snooze & Silent Mode)
  const snoozed = st.settings.snoozedUntil || {};
  const ccSnoozed = snoozed['cc-due'] > Date.now();
  let bannerHtml = '';
  if (st.settings.notificationMode !== 'OFF' && !ccSnoozed) {
    if (cf.ccShortage > 0) {
      bannerHtml = `<div class="banner danger"><span>💳 Kas kurang <strong>${formatIDRShort(cf.ccShortage, blur)}</strong> utk CC</span><div style="display:flex;gap:5px"><button class="btn-pay" id="btnBannerPayCC">Bayar</button><button class="btn-ghost-sm" id="btnSnoozeCC">Tunda</button></div></div>`;
    } else if (cf.ccReminderDue) {
      bannerHtml = `<div class="banner-soft"><span>🔔 CC <strong>${formatIDRShort(cf.ccPending, blur)}</strong> · ${cf.ccDaysLeft}h lagi</span><div style="display:flex;gap:5px"><button class="btn-accent-sm" id="btnBannerPayCC">Bayar</button><button class="btn-ghost-sm" id="btnSnoozeCC">1h</button></div></div>`;
    }
  }
  $('ccReminderBanner').innerHTML = bannerHtml;

  // Presets (100% Optional)
  $('presetRow').innerHTML = st.presets.map((p) =>
    `<button type="button" class="mini-chip ${ui.selectedPreset === p ? 'active' : ''}" data-preset="${escapeHtml(p)}">${escapeHtml(p)}</button>`
  ).join('') + `<button type="button" class="mini-chip" id="btnAddPreset">+ Tag</button>`;

  // Live Cashflow Bar Chart (Masuk / Keluar / Invest)
  const totalIn = Math.max(0, cf.effectiveInflow);
  const totalOut = Math.max(0, cf.monthConsumption);
  const totalInv = Math.max(0, cf.monthInvest);
  const chartSum = Math.max(1, totalIn + totalOut + totalInv);
  const pctIn = (totalIn / chartSum) * 100;
  const pctOut = (totalOut / chartSum) * 100;
  const pctInv = (totalInv / chartSum) * 100;

  // 7-Day Mini Spend Sparkline
  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    last7.push({ key, lbl: dayNames[d.getDay()], spend: 0 });
  }
  for (const tx of st.transactions) {
    if (tx.type !== 'OUTFLOW') continue;
    const k = (tx.timestamp || '').slice(0, 10);
    const slot = last7.find((x) => x.key === k);
    if (slot) slot.spend += Number(tx.amount_idr) || 0;
  }
  const maxDaySpend = Math.max(1, ...last7.map((x) => x.spend));
  const sparkHtml = last7.map((d) => {
    const h = d.spend > 0 ? Math.max(6, Math.round((d.spend / maxDaySpend) * 32)) : 4;
    const cls = d.spend === 0 ? 'empty' : (d.spend === maxDaySpend ? 'peak' : '');
    return `<div class="spark-col" title="${d.lbl}: ${formatIDRShort(d.spend, blur)}"><div class="spark-bar ${cls}" style="height:${h}px"></div><span class="spark-lbl">${d.lbl}</span></div>`;
  }).join('');

  $('homeChartCard').innerHTML = `
    <div class="flex-between">
      <strong class="small">📊 Ringkasan Bulan Ini</strong>
      <button type="button" class="link-pill" id="btnToggle7d">${ui.show7dChart ? 'Tutup 7h ▴' : 'Tren 7h ▾'}</button>
    </div>
    <div class="chart-stack">
      <div class="chart-seg in" style="width:${pctIn.toFixed(1)}%"></div>
      <div class="chart-seg out" style="width:${pctOut.toFixed(1)}%"></div>
      <div class="chart-seg inv" style="width:${pctInv.toFixed(1)}%"></div>
    </div>
    <div class="chart-legend">
      <div class="chart-item">
        <div class="small muted"><span class="chart-dot" style="background:var(--good)"></span>Masuk</div>
        <div class="small ${blur ? 'blur-num' : ''}" style="font-weight:800;margin-top:2px">${formatIDRShort(totalIn, blur)}</div>
      </div>
      <div class="chart-item">
        <div class="small muted"><span class="chart-dot" style="background:var(--bad)"></span>Keluar</div>
        <div class="small ${blur ? 'blur-num' : ''}" style="font-weight:800;margin-top:2px">${formatIDRShort(totalOut, blur)}</div>
      </div>
      <div class="chart-item">
        <div class="small muted"><span class="chart-dot" style="background:var(--blue)"></span>Invest</div>
        <div class="small ${blur ? 'blur-num' : ''}" style="font-weight:800;margin-top:2px">${formatIDRShort(totalInv, blur)}</div>
      </div>
    </div>
    ${ui.show7dChart ? `<div class="spark-7d">${sparkHtml}</div>` : ''}
  `;

  // Multi-Select & Date Group Controls
  $('btnTxGroupDate').textContent = ui.txGroupByDate ? '📅 Per Tanggal' : '☰ Semua';
  $('btnMultiSelect').textContent = ui.multiSelectMode ? 'Selesai' : '☑ Pilih';
  $('multiActionBar').classList.toggle('hidden', !ui.multiSelectMode);
  const selCount = ui.selectedTxIds.size;
  $('btnDeleteSelectedTx').textContent = `Hapus (${selCount})`;
  $('btnDeleteSelectedTx').disabled = selCount === 0;

  // Filtered Recent Transactions (Grouped by Date OR Flat with full date)
  const list = getFilteredTransactions(st).slice(0, 80);
  const renderTxCard = (tx) => {
    const sign = tx.type === 'INFLOW' ? '+' : tx.type === 'INVEST' ? '→' : '-';
    const cls = tx.type === 'INFLOW' ? 'good' : tx.type === 'INVEST' ? 'info' : tx.type === 'CC_PAY' ? 'warn' : '';
    const isEditing = !ui.multiSelectMode && ui.editingTxId === tx.id;
    const isChecked = ui.selectedTxIds.has(tx.id);
    const primaryAmt = tx.input_currency === 'USD'
      ? `${sign} ${formatUSD(tx.amount_usd, blur)}`
      : `${sign} ${formatIDR(tx.amount_idr, blur)}`;
    const dateStr = formatShortDate(tx.timestamp);
    const payLbl = tx.payment_method === 'CREDIT_CARD' ? 'CC' : tx.payment_method === 'CASH' ? 'Tunai' : tx.payment_method === 'EWALLET' ? 'E-Wallet' : 'Bank';
    const promoBadge = tx.promo_savings_idr > 0 ? `<span class="badge good">-${formatIDRShort(tx.promo_savings_idr, blur)}</span>` : '';

    const ico = tx.type === 'INFLOW' ? '💰' : tx.type === 'INVEST' ? '🌱' : tx.type === 'CC_PAY' ? '💳' : '🛍️';
    return `
      <div class="row-card" data-tx-id="${tx.id}">
        <div class="row-main" data-action="${ui.multiSelectMode ? 'toggle-select-tx' : 'toggle-edit-tx'}" data-id="${tx.id}">
          <div class="row-left">
            ${ui.multiSelectMode ? `<input type="checkbox" class="tx-check" ${isChecked ? 'checked' : ''} tabindex="-1">` : `<span class="row-ico">${ico}</span>`}
            <div>
              <div class="row-amt ${cls}">${primaryAmt}</div>
              <div class="row-meta">${escapeHtml(tx.category || t('noPreset'))} · ${payLbl}${ui.txGroupByDate ? '' : ` · ${dateStr}`} ${promoBadge}</div>
            </div>
          </div>
          ${ui.multiSelectMode ? '' : `
          <div class="row-actions">
            ${tx.type === 'CC_PAY' ? `<button type="button" class="btn-ghost-sm" data-action="revert-cc-pay" data-id="${tx.id}" style="min-height:28px;padding:2px 8px;font-size:11px">↩ Batal Lunas</button>` : ''}
            <button type="button" class="btn-del" data-action="del-tx" data-id="${tx.id}" aria-label="Delete">×</button>
          </div>`}
        </div>
        ${isEditing ? `
          <div class="inline-edit">
            <input type="text" inputmode="decimal" id="editTxAmt" value="${tx.input_currency === 'USD' ? tx.amount_usd : tx.amount_idr}" placeholder="Nominal (${tx.input_currency})">
            <input type="text" id="editTxCat" value="${escapeHtml(tx.category || '')}" placeholder="Label (opsional)">
            <select id="editTxPay">
              <option value="CASH" ${tx.payment_method === 'CASH' ? 'selected' : ''}>Tunai</option>
              <option value="CREDIT_CARD" ${tx.payment_method === 'CREDIT_CARD' ? 'selected' : ''}>Kartu Kredit</option>
              <option value="EWALLET" ${tx.payment_method === 'EWALLET' ? 'selected' : ''}>E-Wallet</option>
              <option value="DEBIT" ${tx.payment_method === 'DEBIT' ? 'selected' : ''}>Bank</option>
            </select>
            <button type="button" class="btn-accent-sm" data-action="save-edit-tx" data-id="${tx.id}">Simpan (${tx.input_currency})</button>
          </div>
        ` : ''}
      </div>
    `;
  };

  if (!list.length) {
    $('txList').innerHTML = `<div class="card muted small">Belum ada catatan untuk filter ini.</div>`;
  } else if (ui.txGroupByDate) {
    const groups = new Map();
    for (const tx of list) {
      const key = (tx.timestamp || '').slice(0, 10) || 'other';
      if (!groups.has(key)) groups.set(key, { iso: tx.timestamp, items: [], net: 0 });
      const g = groups.get(key);
      g.items.push(tx);
      if (tx.type === 'INFLOW') g.net += Number(tx.amount_idr) || 0;
      else if (tx.type === 'OUTFLOW') g.net -= Number(tx.amount_idr) || 0;
    }
    $('txList').innerHTML = [...groups.values()].map((g) => `
      <div class="date-group-head">
        <span>📅 ${formatDateHeading(g.iso)}</span>
        <span class="${g.net >= 0 ? 'good' : 'bad'} ${blur ? 'blur-num' : ''}">${g.net >= 0 ? '+' : ''}${formatIDRShort(g.net, blur)}</span>
      </div>
      ${g.items.map(renderTxCard).join('')}
    `).join('');
  } else {
    $('txList').innerHTML = list.map(renderTxCard).join('');
  }
}

function renderAddAssetForm() {
  const box = $('addAssetCard');
  const type = ui.addAssetType || 'GOLD';
  ui.liveLookupPrice = null;
  const isOnline = navigator.onLine;
  const isMarketType = type === 'STOCK_ID' || type === 'ETF' || type === 'CRYPTO';
  let fieldsHtml = '';

  if (type === 'GOLD') {
    fieldsHtml = `
      <label class="small muted">Merek / Tempat
        <input id="newInvBank" placeholder="cth: Antam / Pegadaian" value="Antam">
      </label>
      <label class="small muted">Berat Emas (gram)
        <input id="newInvUnits" type="number" step="any" placeholder="cth: 5">
      </label>
      <label class="small muted">Satuan Modal
        <select id="newInvCostCurr">
          <option value="IDR" selected>Rupiah (Rp)</option>
          <option value="USD">Dollar ($)</option>
        </select>
      </label>
      <label class="small muted">Total Modal Beli
        <input id="newInvCost" type="number" step="any" placeholder="cth: 7500000">
      </label>
      <label class="small muted full">Target Hasil (%/thn)
        <input id="newInvPa" type="number" step="any" value="8">
      </label>
    `;
  } else if (type === 'BANK_DEPOSITO') {
    fieldsHtml = `
      <label class="small muted">Nama Produk
        <input id="newInvName" placeholder="cth: Deposito / SBN">
      </label>
      <label class="small muted">Bank / Aplikasi
        <input id="newInvBank" placeholder="cth: BCA / SeaBank / Bibit">
      </label>
      <label class="small muted">Satuan Dana
        <select id="newInvCostCurr">
          <option value="IDR" selected>Rupiah (Rp)</option>
          <option value="USD">Dollar ($)</option>
        </select>
      </label>
      <label class="small muted">Total Dana Disimpan
        <input id="newInvCost" type="number" step="any" placeholder="cth: 10000000">
      </label>
      <label class="small muted">Bunga Dijanjikan (%/thn)
        <input id="newInvPa" type="number" step="any" value="6">
      </label>
      <label class="small muted">Pajak Bunga
        <select id="newInvTax">
          <option value="20" selected>20% (Deposito)</option>
          <option value="10">10% (SBN)</option>
          <option value="0">0% (Bebas)</option>
        </select>
      </label>
    `;
  } else if (type === 'STOCK_ID') {
    fieldsHtml = `
      <label class="small muted">Kode Saham Indo (IDX)
        <input id="newInvName" placeholder="cth: BBCA / BBRI / SUPA">
      </label>
      <label class="small muted">Aplikasi Sekuritas
        <input id="newInvBank" placeholder="cth: Stockbit / Ajaib">
      </label>
      <label class="small muted">Jumlah Lot (1 lot = 100 lbr)
        <input id="newInvUnits" type="number" step="any" placeholder="cth: 10">
      </label>
      <label class="small muted">Satuan Modal
        <select id="newInvCostCurr">
          <option value="IDR" selected>Rupiah (Rp)</option>
          <option value="USD">Dollar ($)</option>
        </select>
      </label>
      <label class="small muted">Total Modal Beli
        <input id="newInvCost" type="number" step="any" placeholder="Otomatis / isi manual">
      </label>
      <label class="small muted">Harga Sekarang/lbr (Opsional)
        <input id="newInvCurPx" type="number" step="any" placeholder="${isOnline ? 'Auto saat online' : 'Isi manual offline'}">
      </label>
      <label class="small muted full">Target Hasil (%/thn)
        <input id="newInvPa" type="number" step="any" value="10">
      </label>
    `;
  } else if (type === 'ETF') {
    fieldsHtml = `
      <label class="small muted">Kode Saham / ETF US
        <input id="newInvName" placeholder="cth: VOO / SCHD / AAPL">
      </label>
      <label class="small muted">Aplikasi Broker
        <input id="newInvBank" placeholder="cth: IBKR / Pluang / Gotrade">
      </label>
      <label class="small muted">Jumlah Lembar / Unit
        <input id="newInvUnits" type="number" step="any" placeholder="cth: 2">
      </label>
      <label class="small muted">Satuan Modal
        <select id="newInvCostCurr">
          <option value="IDR" selected>Rupiah (Rp)</option>
          <option value="USD">Dollar ($)</option>
        </select>
      </label>
      <label class="small muted">Total Modal Beli
        <input id="newInvCost" type="number" step="any" placeholder="Otomatis / isi manual">
      </label>
      <label class="small muted">Harga Sekarang $ (Opsional)
        <input id="newInvCurPx" type="number" step="any" placeholder="${isOnline ? 'Auto saat online' : 'Isi manual offline'}">
      </label>
      <label class="small muted full">Target Hasil (%/thn)
        <input id="newInvPa" type="number" step="any" value="10">
      </label>
    `;
  } else {
    fieldsHtml = `
      <label class="small muted">Kode Koin Kripto
        <input id="newInvName" placeholder="cth: BTC / ETH / SOL / USDT">
      </label>
      <label class="small muted">Aplikasi Exchange
        <input id="newInvBank" placeholder="cth: Pintu / Indodax / Binance">
      </label>
      <label class="small muted">Jumlah Koin
        <input id="newInvUnits" type="number" step="any" placeholder="cth: 0.01">
      </label>
      <label class="small muted">Satuan Modal
        <select id="newInvCostCurr">
          <option value="IDR" selected>Rupiah (Rp)</option>
          <option value="USD">Dollar ($)</option>
        </select>
      </label>
      <label class="small muted">Total Modal Beli
        <input id="newInvCost" type="number" step="any" placeholder="Otomatis / isi manual">
      </label>
      <label class="small muted">Harga Sekarang $ (Opsional)
        <input id="newInvCurPx" type="number" step="any" placeholder="${isOnline ? 'Auto saat online' : 'Isi manual offline'}">
      </label>
      <label class="small muted full">Target Hasil (%/thn)
        <input id="newInvPa" type="number" step="any" value="12">
      </label>
    `;
  }

  box.innerHTML = `
    <div class="flex-between">
      <strong>Tambah Aset Baru</strong>
      <button type="button" class="link-pill" id="btnCloseAddAsset">Tutup</button>
    </div>
    <div class="inline-edit" style="border-top:none;padding-top:8px;margin-top:4px">
      <label class="small muted full">Pilih Jenis Aset
        <select id="newInvType">
          <option value="GOLD" ${type === 'GOLD' ? 'selected' : ''}>🪙 Emas (Antam / Pegadaian)</option>
          <option value="BANK_DEPOSITO" ${type === 'BANK_DEPOSITO' ? 'selected' : ''}>🏦 Bank / Deposito / SBN</option>
          <option value="STOCK_ID" ${type === 'STOCK_ID' ? 'selected' : ''}>🇮🇩 Saham Indonesia (IDX)</option>
          <option value="ETF" ${type === 'ETF' ? 'selected' : ''}>🇺🇸 Saham / ETF Amerika (US)</option>
          <option value="CRYPTO" ${type === 'CRYPTO' ? 'selected' : ''}>₿ Kripto (BTC / ETH / USDT)</option>
        </select>
      </label>
      ${fieldsHtml}
      ${isMarketType ? `<div id="liveLookupHint" class="small muted full">${isOnline ? 'Ketik kode saham/koin → harga live otomatis dicek' : 'Mode Offline — silakan isi modal & harga sekarang secara manual'}</div>` : ''}
      <button type="button" class="btn-accent-sm full" id="btnSaveNewAsset">Simpan Aset</button>
    </div>
  `;
}

function renderInvest(st, pf, cf) {
  const blur = !!st.settings.privacyBlur;
  const goldPx = st.market.goldMode === 'BUYBACK' ? st.market.goldBuybackIdr : st.market.goldSpotIdr;

  $('investSummaryCard').innerHTML = `
    <div class="flex-between">
      <div>
        <div class="muted small">Total Tabungan &amp; Aset</div>
        <div class="kpi-val ${blur ? 'blur-num' : ''}">${formatIDR(pf.totalValueIdr, blur)}</div>
        <div class="small muted">Setara ${formatUSD(pf.totalValueUsd, blur)} · Kurs Rp ${st.market.usdidr.toLocaleString('id-ID')}</div>
      </div>
      <div style="text-align:right">
        <div class="small ${pf.totalPnlIdr >= 0 ? 'good' : 'bad'}">Rupiah: ${pf.totalPnlIdr >= 0 ? '+' : ''}${pf.totalPnlIdrPct.toFixed(1)}%</div>
        <div class="small ${pf.totalPnlUsd >= 0 ? 'good' : 'bad'}">Dollar: ${pf.totalPnlUsd >= 0 ? '+' : ''}${pf.totalPnlUsdPct.toFixed(1)}%</div>
        <span class="badge ${pf.portfolioFxIllusion ? 'warn' : pf.totalPnlUsd >= 0 ? 'good' : 'bad'}">${pf.portfolioFxIllusion ? 'Turun di $' : pf.totalPnlUsd >= 0 ? '✓ Untung' : 'Rugi'}</span>
      </div>
    </div>
    <div class="gauge-bar">
      <div class="gauge-idr" style="width:${pf.idrExposurePct.toFixed(0)}%"></div>
      <div class="gauge-usd" style="width:${pf.hedgeExposurePct.toFixed(0)}%"></div>
    </div>
    <div class="flex-between small muted">
      <span>Porsi Rupiah: ${pf.idrExposurePct.toFixed(0)}%</span>
      <span>Porsi Emas/USD: ${pf.hedgeExposurePct.toFixed(0)}%</span>
    </div>
    <div class="flex-between mt6 small">
      <span>Emas (${st.market.goldMode === 'SPOT' ? 'Beli' : 'Jual'}): <strong>${formatIDR(goldPx)}/gr</strong></span>
      <div style="display:flex;gap:4px">
        <button class="btn-ghost-sm" id="btnSyncAssets" style="min-height:26px;padding:2px 8px">🔄 Harga Live</button>
        <button class="btn-ghost-sm" id="btnGoldMode" style="min-height:26px;padding:2px 8px">${st.market.goldMode === 'SPOT' ? 'Jual' : 'Beli'}</button>
        <button class="btn-ghost-sm" id="btnEditGold" style="min-height:26px;padding:2px 8px">Ubah</button>
      </div>
    </div>
  `;

  // Filter items
  const filtered = pf.items.filter((it) => {
    if (ui.assetFilter === 'ALL') return true;
    if (ui.assetFilter === 'GOLD') return it.asset_type === 'GOLD';
    if (ui.assetFilter === 'BANK') return it.asset_type === 'BANK_DEPOSITO' || it.asset_type === 'SBN_BOND';
    if (ui.assetFilter === 'STOCK') return it.isEquity;
    if (ui.assetFilter === 'CRYPTO') return it.asset_type === 'CRYPTO';
    return true;
  });

  const renderAssetCard = (it) => {
    const isEditing = ui.editingInvId === it.id;
    const gapBadge = it.gapIdr >= 0
      ? `<span class="badge good">✓ Di atas target</span>`
      : `<span class="badge bad">Di bawah target</span>`;
    const peWord = it.peBadge
      ? (it.peBadge.label === 'CHEAP' ? 'Murah' : it.peBadge.label === 'FAIR' ? 'Wajar' : it.peBadge.label === 'PRICY' ? 'Mahal' : 'Rugi')
      : '';
    const peHtml = it.peBadge ? ` · Harga <span class="badge ${it.peBadge.cls}">${peWord}</span>` : '';
    const statusSimple = it.fxStatus === 'DOUBLE UNTUNG' ? 'Untung Rp & $'
      : it.fxStatus === 'FX RUGI !' ? 'Untung Rp, Turun di $'
      : it.fxStatus === 'FX HEDGED' ? 'Aman Kurs' : 'Rugi';
    const cleanSym = (it.asset_symbol || it.asset_name || '').trim().split(/\s+/)[0].toUpperCase().replace(/\.JK$/i, '');
    const officialLink = it.asset_type === 'STOCK_ID'
      ? `https://www.idx.co.id/id/perusahaan-tercatat/profil-perusahaan-tercatat/${encodeURIComponent(cleanSym)}`
      : (it.asset_type === 'STOCK_US' || it.asset_type === 'ETF')
        ? `https://www.nasdaq.com/market-activity/stocks/${encodeURIComponent(cleanSym.toLowerCase())}`
        : '';
    const livePxLine = it.isEquity
      ? `Harga Pasar: <strong>${it.native_currency === 'USD' ? `${formatUSD(it.current_price_native)} (${formatIDRShort((it.current_price_native || 0) * st.market.usdidr)})` : formatIDR(it.current_price_native)}</strong>` +
        (officialLink ? ` · <a href="${officialLink}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;font-weight:700">${it.asset_type === 'STOCK_ID' ? 'IDX Resmi ↗' : 'Bursa US ↗'}</a>` : '')
      : '';
    const buyDateText = formatShortDate(it.buy_date);

    return `
      <div class="row-card">
        <div class="row-main" data-action="toggle-edit-inv" data-id="${it.id}">
          <div class="row-left">
            <div>
              <div class="row-amt">${escapeHtml(it.asset_name)} <span class="muted small">(${escapeHtml(it.bank_or_platform || it.asset_type)})</span></div>
              ${livePxLine ? `<div class="row-meta">${livePxLine}</div>` : ''}
              <div class="row-meta">
                Nilai: <strong class="${blur ? 'blur-num' : ''}">${formatIDRShort(it.valIdr, blur)}</strong> ·
                Rp <span class="${it.pnlIdr >= 0 ? 'good' : 'bad'}">${it.pnlIdrPct >= 0 ? '+' : ''}${it.pnlIdrPct.toFixed(1)}%</span> ·
                $ <span class="${it.pnlUsd >= 0 ? 'good' : 'bad'}">${it.pnlUsdPct >= 0 ? '+' : ''}${it.pnlUsdPct.toFixed(1)}%</span>
              </div>
              <div class="row-meta">
                Hasil: <strong>${it.actualPaPct.toFixed(1)}%/thn</strong> ${gapBadge}${peHtml}
              </div>
              <div class="row-meta">
                <span class="badge ${it.fxBadgeClass}">${statusSimple}</span> · Tgl Beli: ${buyDateText}
              </div>
              ${it.auto_analysis ? `
                <div class="row-meta">
                  <span class="badge ${it.auto_analysis.riskCls}">${it.auto_analysis.risk === 'LOW RISK' ? 'Risiko Rendah' : it.auto_analysis.risk === 'MODERATE' ? 'Risiko Sedang' : 'Risiko Tinggi'}</span>
                  ${escapeHtml(it.auto_analysis.summary)}
                </div>
              ` : ''}
            </div>
          </div>
          <div class="row-actions">
            <button type="button" class="btn-del" data-action="del-inv" data-id="${it.id}">×</button>
          </div>
        </div>
        ${isEditing ? `
          <div class="inline-edit">
            <label class="small muted">Jumlah (${it.asset_type === 'GOLD' ? 'gram' : it.asset_type === 'STOCK_ID' ? 'lembar' : 'unit'})
              <input type="number" step="any" id="editInvUnits" value="${it.units}">
            </label>
            <label class="small muted">Mata Uang Update
              <select id="editInvCurr">
                <option value="IDR" ${it.native_currency === 'IDR' ? 'selected' : ''}>Rupiah (Rp)</option>
                <option value="USD" ${it.native_currency === 'USD' ? 'selected' : ''}>Dollar ($)</option>
              </select>
            </label>
            <label class="small muted">${it.asset_type === 'BANK_DEPOSITO' || it.asset_type === 'SBN_BOND' ? 'Bunga Diterima' : 'Harga Sekarang (Manual)'}
              <input type="number" step="any" id="editInvPrice" value="${it.asset_type === 'BANK_DEPOSITO' || it.asset_type === 'SBN_BOND' ? (it.actual_interest_idr || 0) : (it.current_price_native || 0)}">
            </label>
            <label class="small muted">Target Hasil (%/thn)
              <input type="number" step="any" id="editInvPa" value="${it.expected_pa_pct || 0}">
            </label>
            <button type="button" class="btn-accent-sm full" data-action="save-edit-inv" data-id="${it.id}">Simpan Update</button>
          </div>
        ` : ''}
      </div>
    `;
  };

  const groupLabels = { ASSET: 'Per Aset', DATE: '📅 Per Tanggal', BANK: 'Per Bank' };
  $('btnGroupBy').textContent = groupLabels[ui.assetGroupMode] || 'Per Aset';

  if (ui.assetGroupMode === 'BANK') {
    const groups = {};
    for (const it of filtered) {
      const k = it.bank_or_platform || 'Lainnya';
      if (!groups[k]) groups[k] = { val: 0, pnl: 0, count: 0, paSum: 0 };
      groups[k].val += it.valIdr;
      groups[k].pnl += it.pnlIdr;
      groups[k].paSum += it.actualPaPct;
      groups[k].count++;
    }
    $('assetList').innerHTML = Object.entries(groups).map(([bank, g]) => `
      <div class="row-card">
        <div class="flex-between">
          <strong>${escapeHtml(bank)} <span class="muted small">(${g.count})</span></strong>
          <strong class="${blur ? 'blur-num' : ''}">${formatIDRShort(g.val, blur)}</strong>
        </div>
        <div class="flex-between small mt6">
          <span class="${g.pnl >= 0 ? 'good' : 'bad'}">Untung/Rugi: ${g.pnl >= 0 ? '+' : ''}${formatIDRShort(g.pnl, blur)}</span>
          <span class="muted">Rata-rata: ${(g.paSum / g.count).toFixed(1)}%/thn</span>
        </div>
      </div>
    `).join('');
  } else if (ui.assetGroupMode === 'DATE') {
    const sorted = [...filtered].sort((a, b) => String(b.buy_date || '').localeCompare(String(a.buy_date || '')));
    const groups = new Map();
    for (const it of sorted) {
      const k = it.buy_date || 'other';
      if (!groups.has(k)) groups.set(k, { date: k, items: [], val: 0 });
      const g = groups.get(k);
      g.items.push(it);
      g.val += it.valIdr;
    }
    $('assetList').innerHTML = [...groups.values()].map((g) => `
      <div class="date-group-head">
        <span>📅 ${formatDateHeading(g.date)}</span>
        <span class="${blur ? 'blur-num' : ''}">${formatIDRShort(g.val, blur)}</span>
      </div>
      ${g.items.map(renderAssetCard).join('')}
    `).join('');
  } else {
    $('assetList').innerHTML = filtered.map(renderAssetCard).join('');
  }

  // Promo Radar (Rule #9 safety check)
  const lockWarn = cf.freeLiquidCash <= 0
    ? '<div class="banner"><span>⚠ Free Liquid Cash ≤ 0 — Cover CC & Buffer before locking promos.</span></div>'
    : '';
  $('promoRadarList').innerHTML = lockWarn + st.promoRadar.map((pr) => `
    <div class="row-card">
      <div class="flex-between">
        <strong>${escapeHtml(pr.title)}</strong>
        <span class="badge ${pr.safetyCls}">${pr.safety}</span>
      </div>
      <div class="row-meta">${escapeHtml(pr.provider)} · Score ${pr.worthScore}/100 · ${escapeHtml(pr.summary)}</div>
    </div>
  `).join('');
}

function renderMacro(st, cf, pf, macro) {
  const blur = !!st.settings.privacyBlur;
  const m = st.market;

  const regimeIndo = macro.regime === 'CALM' ? 'Ekonomi Tenang' : macro.regime === 'HEDGE FX' ? 'Waspada Kurs $' : 'Mode Hemat';
  $('macroScoreCard').innerHTML = `
    <div class="flex-between">
      <div>
        <div class="muted small">Kondisi Ekonomi Saat Ini</div>
        <div class="kpi-val"><span class="badge ${macro.badgeClass}" style="font-size:12px;padding:4px 10px">${regimeIndo}</span></div>
      </div>
      <div style="text-align:right" class="small">
        <div>Kurs $: <strong>Rp ${m.usdidr.toLocaleString('id-ID')}</strong></div>
        <div class="muted">Bunga BI ${m.biRate}% · AS ${m.fedRate}%</div>
      </div>
    </div>
    <div class="row-meta mt6">Skor risiko ${macro.score}/100 · Inflasi RI ${m.idCpi}% · AS ${m.usCpi}%</div>
  `;

  // Multi-timeframe Spending Review
  const weeklyIdeal = cf.monthlySpendBudget / 4.33;
  const yearlyIdeal = cf.monthlySpendBudget * 12;
  const tfVal = ui.spendTab === 'WEEK'
    ? `Minggu ini: <strong>${formatIDRShort(cf.weekSpend, blur)}</strong> (batas ${formatIDRShort(weeklyIdeal, blur)})`
    : ui.spendTab === 'YEAR'
      ? `Setahun: <strong>${formatIDRShort(cf.yearSpend, blur)}</strong> (batas ${formatIDRShort(yearlyIdeal, blur)})`
      : `Bulan ini: <strong>${formatIDRShort(cf.monthConsumption, blur)}</strong> dari ${formatIDRShort(cf.monthlySpendBudget, blur)}`;
  const fitIndo = macro.fitClass === 'good' ? '✓ Belanja Aman' : macro.fitClass === 'warn' ? 'Kurangi Jajan' : 'Perlu Dihemat';

  const hasMacroBackup = !!st.settings.macroAppliedBackup;
  $('spendingReviewCard').innerHTML = `
    <div class="flex-between">
      <strong>Cek Belanja Kamu</strong>
      <div class="chip-scroll">
        <button class="mini-chip ${ui.spendTab === 'WEEK' ? 'active' : ''}" data-spend-tab="WEEK">Minggu</button>
        <button class="mini-chip ${ui.spendTab === 'MONTH' ? 'active' : ''}" data-spend-tab="MONTH">Bulan</button>
        <button class="mini-chip ${ui.spendTab === 'YEAR' ? 'active' : ''}" data-spend-tab="YEAR">Tahun</button>
      </div>
    </div>
    <div class="mt6 small">${tfVal}</div>
    <div class="mt6 flex-between">
      <span class="badge ${macro.fitClass}">${fitIndo}</span>
      <span class="small muted">Porsi CC: ${cf.ccSharePct.toFixed(0)}% (ideal ≤ ${macro.idealRatios.lifestyle}%)</span>
    </div>
    <div class="mt8 flex-between small">
      <span class="muted">Saran porsi: Belanja ${macro.idealRatios.needs + macro.idealRatios.lifestyle}% · Tabung ${macro.idealRatios.invest + macro.idealRatios.buffer}%</span>
      <button class="btn-accent-sm" id="btnToggleMacroBudget">${hasMacroBackup ? 'Kembalikan' : 'Ikuti Saran'}</button>
    </div>
  `;

  // Saham Probability Screener (Live IDX & US Prices + Official Links + Rule #9)
  const buyPaused = cf.freeLiquidCash <= 0;
  const syncLabel = st.market.lastDailySyncAt
    ? `Update otomatis 1x/hari (${new Date(st.market.lastDailySyncAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })})`
    : 'Update otomatis 1x/hari saat online';
  $('sahamScreenerCard').innerHTML = `
    <div class="flex-between">
      <strong>Pilihan Saham Aman (Harga Live)</strong>
      <span class="badge ${buyPaused ? 'warn' : 'good'}">${buyPaused ? 'Tahan Beli' : 'Siap Nabung'}</span>
    </div>
    <div class="flex-between small muted mt6">
      <span>${navigator.onLine ? syncLabel : 'Offline · Pakai harga terakhir'}</span>
      <button class="link-pill" id="btnSyncAssets" type="button">🔄 Cek Harga</button>
    </div>
    <div class="list-stack mt8">
      ${st.sahamScreener.map((s) => {
        const isUsd = s.currency === 'USD' || !(s.market || '').includes('IDX');
        const pxStr = s.livePrice
          ? (isUsd ? `${formatUSD(s.livePrice)} (${formatIDRShort(s.livePrice * st.market.usdidr)})` : formatIDR(s.livePrice))
          : '-';
        const chg = Number(s.chgPct) || 0;
        const offUrl = s.officialUrl || (isUsd ? `https://www.nasdaq.com/market-activity/stocks/${s.symbol.toLowerCase()}` : `https://www.idx.co.id/id/perusahaan-tercatat/profil-perusahaan-tercatat/${s.symbol}`);
        const tagIndo = s.peTag === 'CHEAP' ? 'Murah' : s.peTag === 'FAIR' ? 'Wajar' : 'Mahal';
        return `
        <div class="kpi-box">
          <div class="flex-between">
            <strong>${s.symbol} <span class="muted small">(${isUsd ? 'Saham US' : 'Saham Indo'})</span></strong>
            <span class="badge ${s.riskCls}">Peluang naik ${s.winProb}%</span>
          </div>
          <div class="row-meta mt6">
            Harga: <strong>${pxStr}</strong> <span class="${chg >= 0 ? 'good' : 'bad'}">(${chg >= 0 ? '+' : ''}${chg.toFixed(1)}%)</span>
            · <a href="${offUrl}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;font-weight:700">${isUsd ? 'Bursa US ↗' : 'IDX Resmi ↗'}</a>
          </div>
          <div class="row-meta">Valuasi: ${tagIndo} · Beli rutin bertahap</div>
        </div>
      `;
      }).join('')}
    </div>
    <div class="muted small mt6">Info bantu belajar, bukan ajakan beli. Bagi rata, maks 15% per saham.</div>
  `;

  // Top Action Recommendations (Rule #9 Priority Hierarchy)
  const actions = [];
  if (cf.ccPending > 0) actions.push(`1. Bayar tagihan CC ${formatIDRShort(cf.ccPending, blur)} sebelum tanggal 5.`);
  if (cf.freeLiquidCash <= 0) actions.push(`2. Amankan dulu uang kas & dana darurat sebelum tambah investasi.`);
  if (cf.paceRatio > 1.1) actions.push(`3. Jaga belanja harian di bawah ${formatIDRShort(cf.safeDailySpend, blur)} agar cukup s/d gajian.`);
  if (pf.idrExposurePct > 70) actions.push(`4. Porsi Rupiah ${pf.idrExposurePct.toFixed(0)}% — pertimbangkan tambah Emas / USD secara rutin.`);
  if (!actions.length) actions.push('✓ Keuanganmu rapi! Kas, tagihan CC, dan tabungan semuanya aman.');

  $('actionAdviceCard').innerHTML = `
    <strong>Saran Singkat Untukmu</strong>
    <div class="mt6 small">${actions.map((a) => `<div style="margin-bottom:5px">${a}</div>`).join('')}</div>
  `;

  // Quick Settings + Export (Collapsible to keep Saran tab super clean)
  $('settingsCard').innerHTML = `
    <button type="button" class="collapse-head" id="btnToggleSettings">
      <span>⚙️ Pengaturan &amp; Backup Data</span>
      <span class="muted small">${ui.showSettings ? 'Tutup ▴' : 'Buka ▾'}</span>
    </button>
    <div class="inline-edit ${ui.showSettings ? '' : 'hidden'}" style="border-top:none;padding-top:10px;margin-top:4px">
      <label class="small muted">Tanggal Gajian (1–28)
        <input id="setPayday" type="number" min="1" max="28" value="${st.settings.paydayDate}">
      </label>
      <label class="small muted">Gaji Bulanan (Rp)
        <input id="setGaji" type="number" value="${st.settings.expectedGajiIdr}">
      </label>
      <label class="small muted">Dana Darurat (Rp)
        <input id="setFloor" type="number" value="${st.settings.emergencyFloorIdr}">
      </label>
      <label class="small muted">Mode Notifikasi
        <select id="setNotif">
          <option value="CALM" ${st.settings.notificationMode === 'CALM' ? 'selected' : ''}>Tenang (Default)</option>
          <option value="ESSENTIAL" ${st.settings.notificationMode === 'ESSENTIAL' ? 'selected' : ''}>Penting Saja</option>
          <option value="OFF" ${st.settings.notificationMode === 'OFF' ? 'selected' : ''}>Senyap</option>
        </select>
      </label>
      <label class="small muted full">Auto-Hapus Catatan Lama
        <select id="setAutoDel">
          <option value="OFF" ${(st.settings.autoDeletePolicy || 'OFF') === 'OFF' ? 'selected' : ''}>Mati (Simpan Semua)</option>
          <option value="DAILY" ${st.settings.autoDeletePolicy === 'DAILY' ? 'selected' : ''}>Per Hari (Hapus &gt; 1 Hari)</option>
          <option value="MONTHLY" ${st.settings.autoDeletePolicy === 'MONTHLY' ? 'selected' : ''}>Per Bulan (Hapus &gt; 30 Hari)</option>
          <option value="YEARLY" ${st.settings.autoDeletePolicy === 'YEARLY' ? 'selected' : ''}>Per Tahun (Hapus &gt; 1 Tahun)</option>
        </select>
      </label>
      <button type="button" class="btn-accent-sm" id="btnSaveSettings">Simpan</button>
      <button type="button" class="btn-ghost-sm" id="btnExportCsv">Unduh Excel (CSV)</button>
      <button type="button" class="btn-ghost-sm" id="btnBackupJson">Simpan Backup (JSON)</button>
      <button type="button" class="btn-ghost-sm" id="btnRestoreJson">Pulihkan Backup</button>
      <input type="file" id="restoreJsonFile" accept=".json,application/json" class="hidden">
      <button type="button" class="btn-ghost-sm full" id="btnResetDemo">Reset Data Contoh</button>
    </div>
  `;
}

// =========================================================================
// CAR / HANDS-FREE AUDIO BRIEFING (Rule #10: Privacy-Aware TTS)
// =========================================================================
function playAudioBriefing() {
  if (!('speechSynthesis' in window)) {
    return showToast('Audio briefing not supported on this browser.', false);
  }
  const st = getState();
  const cf = computeCashflowMetrics(st);
  const pf = computePortfolio(st);
  const blur = !!st.settings.privacyBlur;

  const text = blur
    ? `Privacy mode active. Spending pace is ${cf.paceRatio <= 1.05 ? 'on track' : 'above budget'}. ${cf.ccPending > 0 ? 'Credit card bill is pending before date five.' : 'Credit card is paid.'} Portfolio USD status is ${pf.totalPnlUsd >= 0 ? 'positive' : 'negative'}.`
    : `Safe daily spend today is ${Math.round(cf.safeDailySpend)} Rupiah. Credit card due before date five is ${Math.round(cf.ccPending)} Rupiah. USD to Rupiah is ${st.market.usdidr}. Portfolio real USD profit is ${pf.totalPnlUsd.toFixed(0)} dollars.`;

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'en-US';
  window.speechSynthesis.speak(utter);
  showToast(blur ? '🔊 Playing Privacy-Safe Audio Briefing' : '🔊 Playing Daily Audio Briefing', false);
}

// =========================================================================
// AUTO MOBILE WI-FI QR & LIVE LATENCY CHECKER
// =========================================================================
let lastMobileUrl = window.location.origin;

async function runWifiAutoCheck() {
  const diag = $('wifiDiagBox');
  const qrBox = $('qrBox');
  const urlText = $('qrUrlText');
  diag.innerHTML = '<span class="muted">Testing Wi-Fi connection...</span>';

  const t0 = performance.now();
  try {
    const res = await fetch('/api/net', { cache: 'no-store' });
    const ms = Math.max(1, Math.round(performance.now() - t0));
    const data = await res.json();
    lastMobileUrl = data.mobileUrl || window.location.origin;
    qrBox.innerHTML = makeQrSvg(lastMobileUrl);
    urlText.textContent = lastMobileUrl;

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const netType = conn && (conn.type || conn.effectiveType) ? ` · Link: ${conn.type || conn.effectiveType}` : '';
    const extraIps = data.lanIPs && data.lanIPs.length > 1
      ? `<div class="muted mt6">Other IPs: ${data.lanIPs.slice(1).join(', ')}</div>` : '';

    diag.innerHTML = `
      <div><span class="badge good">✓ WI-FI OK</span> <strong>Ping: ${ms} ms</strong>${netType}</div>
      <div class="muted mt6">Online: ${navigator.onLine ? 'Yes' : 'No'} · Host: ${window.location.host}</div>
      ${extraIps}
    `;
  } catch (_) {
    lastMobileUrl = window.location.origin;
    qrBox.innerHTML = makeQrSvg(lastMobileUrl);
    urlText.textContent = lastMobileUrl;
    diag.innerHTML = `
      <div><span class="badge warn">OFFLINE / CACHED</span></div>
      <div class="muted mt6">App is running 100% offline from Service Worker cache. Connect phone &amp; PC to the same Wi-Fi to sync.</div>
    `;
  }
}

// =========================================================================
// EVENT WIRING
// =========================================================================
function bindEvents() {
  // Bottom Nav (Auto-loads live stock/crypto prices when opening Tabungan while online)
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.activeTab = btn.dataset.tab;
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${ui.activeTab}`));
      $('mainScroll').scrollTop = 0;
      renderAll();
      if (ui.activeTab === 'invest' && navigator.onLine && Date.now() - ui.lastTabInvestSyncAt > 300000) {
        ui.lastTabInvestSyncAt = Date.now();
        syncAssetPricesAndAnalyze().then((r) => { if (r.updated > 0) renderAll(); });
      }
    });
  });

  // Top Bar Utilities
  $('btnNotif').addEventListener('click', () => {
    $('quickMenu').classList.add('hidden');
    $('notifTray').classList.toggle('hidden');
    renderAll();
  });
  $('notifTray').addEventListener('click', (e) => {
    const st = getState();
    if (e.target.id === 'btnCloseNotif') {
      $('notifTray').classList.add('hidden');
      return;
    }
    if (e.target.id === 'btnCycleNotifMode') {
      const modes = ['CALM', 'ESSENTIAL', 'OFF'];
      st.settings.notificationMode = modes[(modes.indexOf(st.settings.notificationMode) + 1) % modes.length];
      renderAll();
      return;
    }
    const btn = e.target.closest('[data-notif-act]');
    if (!btn) return;
    const act = btn.dataset.notifAct;
    const id = btn.dataset.notifId;

    if (act === 'notif-pay-cc') {
      $('notifTray').classList.add('hidden');
      const payBtn = $('btnPayCC');
      if (payBtn) payBtn.click();
    } else if (act === 'notif-snooze') {
      st.settings.snoozedUntil = st.settings.snoozedUntil || {};
      st.settings.snoozedUntil[id] = Date.now() + 86400000;
      renderAll();
      showToast('Ditunda 1 hari dengan tenang', false);
    } else if (act === 'notif-dismiss') {
      st.settings.dismissedIds = st.settings.dismissedIds || [];
      if (!st.settings.dismissedIds.includes(id)) st.settings.dismissedIds.push(id);
      renderAll();
    } else if (act === 'notif-go-macro') {
      $('notifTray').classList.add('hidden');
      document.querySelector('.nav-btn[data-tab="macro"]').click();
    } else if (act === 'notif-go-invest') {
      $('notifTray').classList.add('hidden');
      document.querySelector('.nav-btn[data-tab="invest"]').click();
    }
  });
  $('btnMenu').addEventListener('click', () => {
    $('notifTray').classList.add('hidden');
    $('quickMenu').classList.toggle('hidden');
  });
  $('btnQrConnect').addEventListener('click', () => {
    $('quickMenu').classList.add('hidden');
    $('qrModal').classList.remove('hidden');
    runWifiAutoCheck();
  });
  $('btnCloseQr').addEventListener('click', () => $('qrModal').classList.add('hidden'));
  $('qrModal').addEventListener('click', (e) => {
    if (e.target.id === 'qrModal') $('qrModal').classList.add('hidden');
  });
  $('btnTestWifi').addEventListener('click', runWifiAutoCheck);
  $('btnCopyUrl').addEventListener('click', () => {
    if (navigator.clipboard) navigator.clipboard.writeText(lastMobileUrl).catch(() => {});
    showToast(`Copied ${lastMobileUrl}`, false);
  });
  $('btnAudio').addEventListener('click', playAudioBriefing);
  $('btnBlur').addEventListener('click', () => {
    const st = getState();
    st.settings.privacyBlur = !st.settings.privacyBlur;
    renderAll();
  });
  $('btnLang').addEventListener('click', () => {
    const st = getState();
    st.settings.language = st.settings.language === 'ID' ? 'EN' : 'ID';
    renderAll();
  });
  $('btnTheme').addEventListener('click', () => {
    const st = getState();
    const order = ['dark', 'light', 'oled'];
    st.settings.theme = order[(order.indexOf(st.settings.theme) + 1) % order.length];
    renderAll();
  });

  // Entry Type Switch
  $('entryTypeRow').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    ui.entryType = btn.dataset.type;
    document.querySelectorAll('#entryTypeRow .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    $('btnToggleMore').classList.toggle('hidden', ui.entryType !== 'OUTFLOW');
    if (ui.entryType !== 'OUTFLOW') $('moreOptionsBox').classList.add('hidden');
  });

  // Expandable More Options (Payment / CC / Cicilan / Promo)
  $('btnToggleMore').addEventListener('click', () => {
    $('moreOptionsBox').classList.toggle('hidden');
  });
  $('payMethodRow').addEventListener('change', (e) => {
    if (e.target.name === 'payMethod') {
      $('cicilanRow').classList.toggle('hidden', e.target.value !== 'CREDIT_CARD');
    }
  });
  $('cicilanRow').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cicilan]');
    if (!btn) return;
    ui.cicilan = Number(btn.dataset.cicilan) || 1;
    document.querySelectorAll('#cicilanRow .mini-chip').forEach((b) => b.classList.toggle('active', b === btn));
  });

  // Currency Mode Cycle (Rp x1rb -> Rp Penuh -> USD $)
  $('btnCurrencyMode').addEventListener('click', () => {
    const st = getState();
    const modes = ['IDR_X1K', 'IDR_EXACT', 'USD'];
    st.settings.defaultInputMode = modes[(modes.indexOf(st.settings.defaultInputMode) + 1) % modes.length];
    updateModeButton();
    updateNominalPreview();
    saveState();
  });

  // Live Nominal Preview & Enter-to-Save
  $('nominalInput').addEventListener('input', updateNominalPreview);
  $('nominalInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !$('btnSaveEntry').disabled) $('btnSaveEntry').click();
  });

  // Save Entry (Optimistic < 4ms)
  $('btnSaveEntry').addEventListener('click', () => {
    const parsed = updateNominalPreview();
    if (!parsed || !parsed.valid) return;

    const st = getState();
    const payEl = document.querySelector('input[name="payMethod"]:checked');
    const paymentMethod = ui.entryType === 'OUTFLOW' ? (payEl ? payEl.value : 'CASH') : 'DEBIT';
    const promoRaw = $('promoSaveInput').value.trim();
    const promoParsed = promoRaw ? parseSmartInput(promoRaw, st.settings.defaultInputMode, st.market.usdidr) : null;

    pushUndo('Add Entry');
    const months = paymentMethod === 'CREDIT_CARD' ? ui.cicilan : 1;
    const perIdr = Math.round(parsed.amount_idr / months);
    const perUsd = parsed.amount_usd / months;

    for (let i = 0; i < months; i++) {
      const dt = new Date();
      if (i > 0) dt.setMonth(dt.getMonth() + i);
      st.transactions.unshift({
        id: `tx-${Date.now()}-${i}`,
        timestamp: dt.toISOString(),
        type: ui.entryType,
        input_currency: parsed.currency,
        amount_idr: perIdr,
        amount_usd: perUsd,
        fx_rate_snapshot: st.market.usdidr,
        category: ui.selectedPreset || '',
        payment_method: paymentMethod,
        cc_paid: false,
        promo_savings_idr: i === 0 && promoParsed && promoParsed.valid ? promoParsed.amount_idr : 0,
        note: months > 1 ? `Cicilan ${i + 1}/${months}` : ''
      });
    }

    $('nominalInput').value = '';
    $('promoSaveInput').value = '';
    ui.selectedPreset = '';
    ui.cicilan = 1;
    updateNominalPreview();
    renderAll();
    showToast(`Saved ${formatIDR(parsed.amount_idr)}`);
  });

  // Delete Confirmation Modal Events
  $('btnConfirmCancel').addEventListener('click', () => {
    ui.pendingConfirmAction = null;
    $('confirmModal').classList.add('hidden');
  });
  $('confirmModal').addEventListener('click', (e) => {
    if (e.target.id === 'confirmModal') {
      ui.pendingConfirmAction = null;
      $('confirmModal').classList.add('hidden');
    }
  });
  $('btnConfirmOk').addEventListener('click', () => {
    const fn = ui.pendingConfirmAction;
    ui.pendingConfirmAction = null;
    $('confirmModal').classList.add('hidden');
    if (fn) fn();
  });

  // Quick Nominal Chips (+25rb, +50rb, +100rb, +250rb)
  $('quickAmtRow').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick-amt]');
    if (!btn) return;
    const addK = Number(btn.dataset.quickAmt) || 0;
    const st = getState();
    const curRaw = $('nominalInput').value.trim();
    const mode = st.settings.defaultInputMode;
    if (mode === 'IDR_EXACT') {
      const prev = Number(curRaw.replace(/[^0-9.]/g, '')) || 0;
      $('nominalInput').value = String(prev + addK * 1000);
    } else if (mode === 'USD') {
      const prev = Number(curRaw.replace(/[^0-9.]/g, '')) || 0;
      $('nominalInput').value = String(prev + addK);
    } else {
      const prev = Number(curRaw.replace(/[^0-9.]/g, '')) || 0;
      $('nominalInput').value = String(prev + addK);
    }
    updateNominalPreview();
  });

  // Quick Search Toggle & Live Filter
  $('btnToggleSearch').addEventListener('click', () => {
    const wrap = $('txSearchWrap');
    wrap.classList.toggle('hidden');
    if (wrap.classList.contains('hidden')) {
      ui.txSearch = '';
      $('txSearchInput').value = '';
      renderAll();
    } else {
      $('txSearchInput').focus();
    }
  });
  $('txSearchInput').addEventListener('input', (e) => {
    ui.txSearch = e.target.value;
    renderHome(getState(), computeCashflowMetrics(getState()), computePortfolio(getState()));
  });

  // Transaction Group by Date Toggle
  $('btnTxGroupDate').addEventListener('click', () => {
    ui.txGroupByDate = !ui.txGroupByDate;
    renderAll();
  });

  // Transaction Filter Chips & Multi-Select Delete
  $('txFilterRow').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tx-filter]');
    if (!btn) return;
    ui.txFilter = btn.dataset.txFilter;
    document.querySelectorAll('#txFilterRow .mini-chip').forEach((b) => b.classList.toggle('active', b === btn));
    renderAll();
  });
  $('btnMultiSelect').addEventListener('click', () => {
    ui.multiSelectMode = !ui.multiSelectMode;
    ui.selectedTxIds.clear();
    ui.editingTxId = null;
    renderAll();
  });
  $('btnCancelMulti').addEventListener('click', () => {
    ui.multiSelectMode = false;
    ui.selectedTxIds.clear();
    renderAll();
  });
  $('btnSelectAllTx').addEventListener('click', () => {
    const visible = getFilteredTransactions(getState());
    if (ui.selectedTxIds.size === visible.length) {
      ui.selectedTxIds.clear();
    } else {
      visible.forEach((tx) => ui.selectedTxIds.add(tx.id));
    }
    renderAll();
  });
  $('btnDeleteSelectedTx').addEventListener('click', () => {
    const count = ui.selectedTxIds.size;
    if (!count) return;
    askDeleteConfirm(
      `Hapus ${count} Catatan?`,
      `Kamu akan menghapus ${count} catatan terpilih sekaligus. Aksi ini masih bisa dibatalkan lewat tombol UNDO selama 3 detik.`,
      () => {
        const st = getState();
        pushUndo(`Hapus ${count} catatan`);
        st.transactions = st.transactions.filter((tx) => !ui.selectedTxIds.has(tx.id));
        ui.selectedTxIds.clear();
        ui.multiSelectMode = false;
        renderAll();
        showToast(`${count} catatan dihapus`);
      }
    );
  });

  // Presets (Optional tag chips, focus nominal box)
  $('presetRow').addEventListener('click', (e) => {
    if (e.target.id === 'btnAddPreset') {
      const tag = prompt('New optional preset tag (e.g. Parkir):');
      if (tag && tag.trim()) {
        getState().presets.push(tag.trim());
        renderAll();
      }
      return;
    }
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    const val = btn.dataset.preset;
    ui.selectedPreset = ui.selectedPreset === val ? '' : val;
    renderHome(getState(), computeCashflowMetrics(getState()), computePortfolio(getState()));
    updateNominalPreview();
    $('nominalInput').focus();
  });

  // Dynamic Dropdown Switch + Live Auto-Lookup while typing Ticker (Online)
  $('mainScroll').addEventListener('change', (e) => {
    if (e.target && e.target.id === 'newInvType') {
      ui.addAssetType = e.target.value;
      renderAddAssetForm();
    }
  });
  $('mainScroll').addEventListener('input', (e) => {
    if (!e.target || (e.target.id !== 'newInvName' && e.target.id !== 'newInvUnits')) return;
    const type = ui.addAssetType;
    if (type !== 'STOCK_ID' && type !== 'ETF' && type !== 'CRYPTO') return;
    const hint = $('liveLookupHint');
    if (!hint) return;
    if (!navigator.onLine) {
      hint.textContent = 'Mode Offline — isi modal & harga sekarang secara manual';
      return;
    }
    const sym = ($('newInvName') && $('newInvName').value.trim()) || '';
    if (sym.length < 2) return;
    clearTimeout(ui.liveLookupTimer);
    hint.textContent = `🔍 Mencari harga live ${sym.toUpperCase()}...`;
    ui.liveLookupTimer = setTimeout(async () => {
      const res = await lookupLivePrice(type, sym);
      const curHint = $('liveLookupHint');
      if (!curHint) return;
      if (res.ok) {
        ui.liveLookupPrice = res.price;
        const curPxEl = $('newInvCurPx');
        if (curPxEl && !curPxEl.value) curPxEl.value = res.price;
        const fx = getState().market.usdidr;
        const pxText = res.currency === 'USD'
          ? `${formatUSD(res.price)} (${formatIDRShort(res.price * fx)})`
          : formatIDR(res.price);
        const rawU = Number($('newInvUnits') && $('newInvUnits').value) || 0;
        const qty = type === 'STOCK_ID' ? rawU * 100 : rawU;
        const costEl = $('newInvCost');
        if (costEl && !costEl.value && qty > 0) {
          const curr = ($('newInvCostCurr') && $('newInvCostCurr').value) || 'IDR';
          costEl.value = res.currency === 'USD'
            ? (curr === 'USD' ? Number((qty * res.price).toFixed(2)) : Math.round(qty * res.price * fx))
            : Math.round(qty * res.price);
        }
        curHint.innerHTML = `<span class="good">✓ Harga live ${escapeHtml(res.symbol)}: <strong>${pxText}</strong></span>`;
      } else {
        curHint.textContent = 'Harga live tidak ditemukan — silakan isi modal & harga manual';
      }
    }, 550);
  });

  // Delegated Actions on Main Scroll
  $('mainScroll').addEventListener('click', (e) => {
    const st = getState();
    const target = e.target;

    // Clean Collapsible Toggles (7-Day Chart, Promo Radar, Settings)
    if (target.id === 'btnToggle7d') {
      ui.show7dChart = !ui.show7dChart;
      renderAll();
      return;
    }
    if (target.closest('#btnTogglePromos')) {
      const box = $('promoRadarList');
      box.classList.toggle('hidden');
      $('promoChevron').textContent = box.classList.contains('hidden') ? 'Lihat ▾' : 'Tutup ▴';
      return;
    }
    if (target.closest('#btnToggleSettings')) {
      ui.showSettings = !ui.showSettings;
      renderAll();
      return;
    }

    // Inline Default Gaji Edit (Auto-recalculates entire budget)
    if (target.id === 'btnEditGaji') {
      ui.editingGaji = !ui.editingGaji;
      renderAll();
      if (ui.editingGaji && $('quickGajiInput')) $('quickGajiInput').focus();
      return;
    }
    if (target.id === 'btnSaveQuickGaji') {
      const raw = ($('quickGajiInput').value || '').trim();
      const parsed = parseSmartInput(raw, 'IDR_X1K', st.market.usdidr, true);
      if (!parsed.valid) return showToast('Masukkan nominal gaji > 0', false);
      pushUndo('Ubah Gaji');
      st.settings.expectedGajiIdr = parsed.amount_idr;
      st.settings.paydayDate = Math.min(28, Math.max(1, Number($('quickPaydayInput').value) || 25));
      ui.editingGaji = false;
      renderAll();
      showToast(`Gaji default diatur ke ${formatIDRShort(parsed.amount_idr)}`);
      return;
    }

    // Quick FX Edit
    if (target.id === 'btnQuickFx') {
      const v = Number(prompt('Set USD/IDR rate (works offline):', st.market.usdidr));
      if (v > 1000) { st.market.usdidr = Math.round(v); renderAll(); }
      return;
    }

    // Snooze CC Banner 1 Day
    if (target.id === 'btnSnoozeCC') {
      st.settings.snoozedUntil = st.settings.snoozedUntil || {};
      st.settings.snoozedUntil['cc-due'] = Date.now() + 86400000;
      renderAll();
      showToast('Pengingat CC ditunda 1 hari', false);
      return;
    }

    // Revert Last CC Payment from Hero Card
    if (target.id === 'btnRevertLastCC') {
      const ccPayTx = st.transactions.find((x) => x.id === target.dataset.id) || st.transactions.find((x) => x.type === 'CC_PAY');
      if (!ccPayTx) return;
      askDeleteConfirm(
        'Kembalikan CC ke Belum Bayar?',
        `Pembayaran CC sebesar ${formatIDR(ccPayTx.amount_idr)} akan dibatalkan, Uang Kas dikembalikan, dan tagihan CC muncul lagi.`,
        () => revertCCPayment(st, ccPayTx),
        'Ya, Kembalikan',
        'btn-accent-sm'
      );
      return;
    }

    // Mark CC Paid with Confirmation Guardrail (Rule #1: Zero Double-Counting + Fully Reversible)
    if (target.id === 'btnPayCC' || target.id === 'btnBannerPayCC') {
      const cf = computeCashflowMetrics(st);
      if (cf.ccPending <= 0) return;
      askDeleteConfirm(
        'Tandai Tagihan CC Sudah Bayar?',
        `Tagihan CC ${formatIDR(cf.ccPending)} akan dicatat lunas & mengurangi Uang Kas. Jika salah pencet, bisa dikembalikan kapan saja lewat tombol "↩ Batal Lunas".`,
        () => {
          pushUndo('Bayar CC');
          const settledIds = [];
          st.transactions.forEach((tx) => {
            if (tx.type === 'OUTFLOW' && tx.payment_method === 'CREDIT_CARD' && !tx.cc_paid) {
              tx.cc_paid = true;
              settledIds.push(tx.id);
            }
          });
          st.transactions.unshift({
            id: `ccpay-${Date.now()}`,
            timestamp: new Date().toISOString(),
            type: 'CC_PAY',
            input_currency: 'IDR',
            amount_idr: cf.ccPending,
            amount_usd: cf.ccPending / st.market.usdidr,
            fx_rate_snapshot: st.market.usdidr,
            category: 'Bayar Tagihan CC',
            payment_method: 'DEBIT',
            cc_paid: true,
            settled_tx_ids: settledIds,
            promo_savings_idr: 0,
            note: 'Lunas s/d Tgl 5'
          });
          renderAll();
          showToast(`CC Lunas ${formatIDR(cf.ccPending)}`);
        },
        'Ya, Sudah Bayar',
        'btn-accent-sm'
      );
      return;
    }

    // Transaction Click-Edit-Delete
    const actEl = target.closest('[data-action]');
    if (actEl) {
      const act = actEl.dataset.action;
      const id = actEl.dataset.id;

      if (act === 'revert-cc-pay') {
        const ccPayTx = st.transactions.find((x) => x.id === id);
        if (!ccPayTx) return;
        askDeleteConfirm(
          'Kembalikan CC ke Belum Bayar?',
          `Pembayaran CC ${formatIDR(ccPayTx.amount_idr)} akan dibatalkan & tagihan CC aktif lagi.`,
          () => revertCCPayment(st, ccPayTx),
          'Ya, Kembalikan',
          'btn-accent-sm'
        );
      } else if (act === 'toggle-select-tx') {
        if (ui.selectedTxIds.has(id)) ui.selectedTxIds.delete(id);
        else ui.selectedTxIds.add(id);
        renderAll();
      } else if (act === 'toggle-edit-tx') {
        ui.editingTxId = ui.editingTxId === id ? null : id;
        renderAll();
      } else if (act === 'del-tx') {
        const idx = st.transactions.findIndex((x) => x.id === id);
        if (idx >= 0) {
          const row = st.transactions[idx];
          askDeleteConfirm(
            'Hapus Catatan Ini?',
            `${row.category || t('noPreset')} · ${formatIDR(row.amount_idr)}`,
            () => {
              const curIdx = st.transactions.findIndex((x) => x.id === id);
              if (curIdx >= 0) {
                pushUndo('Delete');
                const removed = st.transactions.splice(curIdx, 1)[0];
                renderAll();
                showToast(`Dihapus ${formatIDR(removed.amount_idr)}`);
              }
            }
          );
        }
      } else if (act === 'save-edit-tx') {
        const tx = st.transactions.find((x) => x.id === id);
        if (!tx) return;
        const val = Number($('editTxAmt').value);
        if (!(val > 0)) return;
        pushUndo('Edit');
        if (tx.input_currency === 'USD') {
          tx.amount_usd = val;
          tx.amount_idr = Math.round(val * (tx.fx_rate_snapshot || st.market.usdidr));
        } else {
          tx.amount_idr = Math.round(val);
          tx.amount_usd = val / (tx.fx_rate_snapshot || st.market.usdidr);
        }
        tx.category = $('editTxCat').value.trim();
        tx.payment_method = $('editTxPay').value;
        ui.editingTxId = null;
        renderAll();
        showToast('Updated');
      } else if (act === 'toggle-edit-inv') {
        ui.editingInvId = ui.editingInvId === id ? null : id;
        renderAll();
      } else if (act === 'del-inv') {
        const idx = st.investments.findIndex((x) => x.id === id);
        if (idx >= 0) {
          const item = st.investments[idx];
          askDeleteConfirm(
            'Hapus Aset Ini?',
            `${item.asset_name} (${item.bank_or_platform || item.asset_type})`,
            () => {
              const curIdx = st.investments.findIndex((x) => x.id === id);
              if (curIdx >= 0) {
                pushUndo('Delete Asset');
                const rem = st.investments.splice(curIdx, 1)[0];
                renderAll();
                showToast(`Aset ${rem.asset_name} dihapus`);
              }
            }
          );
        }
      } else if (act === 'save-edit-inv') {
        const lot = st.investments.find((x) => x.id === id);
        if (!lot) return;
        pushUndo('Update Aset');
        lot.units = Number($('editInvUnits').value) || lot.units;
        const rawPx = Number($('editInvPrice').value);
        const editCurr = ($('editInvCurr') && $('editInvCurr').value) || lot.native_currency || 'IDR';
        const fx = st.market.usdidr || 16800;

        if (lot.asset_type === 'BANK_DEPOSITO' || lot.asset_type === 'SBN_BOND') {
          lot.actual_interest_idr = editCurr === 'USD' ? Math.round(rawPx * fx) : Math.round(rawPx);
        } else if (rawPx > 0) {
          if (lot.asset_type === 'GOLD') {
            const idrPerGram = editCurr === 'USD' ? Math.round(rawPx * fx) : Math.round(rawPx);
            if (st.market.goldMode === 'BUYBACK') st.market.goldBuybackIdr = idrPerGram;
            else st.market.goldSpotIdr = idrPerGram;
            lot.current_price_native = idrPerGram;
          } else if (lot.native_currency === 'USD') {
            lot.current_price_native = editCurr === 'IDR' ? (rawPx / fx) : rawPx;
          } else {
            lot.current_price_native = editCurr === 'USD' ? Math.round(rawPx * fx) : rawPx;
          }
        }
        lot.expected_pa_pct = Number($('editInvPa').value) || 0;
        ui.editingInvId = null;
        renderAll();
        showToast(`Aset diperbarui (${editCurr})`);
      }
      return;
    }

    // Live Auto-Sync Prices & Auto-Analyze All Assets
    if (target.id === 'btnSyncAssets') {
      showToast('🔄 Mengambil harga live & analisis...', false);
      Promise.all([syncLiveFxIfOnline(), syncAssetPricesAndAnalyze()]).then(([, res]) => {
        renderAll();
        showToast(res.offline ? 'Mode Offline — pakai harga tersimpan' : `✓ ${res.updated} aset diperbarui & dianalisis`, false);
      });
      return;
    }

    // Invest Tab Controls
    if (target.id === 'btnGoldMode') {
      st.market.goldMode = st.market.goldMode === 'SPOT' ? 'BUYBACK' : 'SPOT';
      renderAll();
      return;
    }
    if (target.id === 'btnEditGold') {
      const cur = st.market.goldMode === 'BUYBACK' ? st.market.goldBuybackIdr : st.market.goldSpotIdr;
      const v = Number(prompt(`Set Gold ${st.market.goldMode} IDR/gram:`, cur));
      if (v > 100000) {
        if (st.market.goldMode === 'BUYBACK') st.market.goldBuybackIdr = Math.round(v);
        else st.market.goldSpotIdr = Math.round(v);
        renderAll();
      }
      return;
    }
    if (target.closest('#assetFilterRow [data-filter]')) {
      ui.assetFilter = target.closest('[data-filter]').dataset.filter;
      document.querySelectorAll('#assetFilterRow .mini-chip').forEach((b) => b.classList.toggle('active', b.dataset.filter === ui.assetFilter));
      renderAll();
      return;
    }
    if (target.id === 'btnGroupBy') {
      const order = ['ASSET', 'DATE', 'BANK'];
      ui.assetGroupMode = order[(order.indexOf(ui.assetGroupMode) + 1) % order.length];
      renderAll();
      return;
    }
    if (target.id === 'btnCloseAddAsset') {
      $('addAssetCard').classList.add('hidden');
      return;
    }
    if (target.id === 'btnToggleAddAsset') {
      const box = $('addAssetCard');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) renderAddAssetForm();
      return;
    }
    if (target.id === 'btnSaveNewAsset') {
      const type = ui.addAssetType || 'GOLD';
      const bank = ($('newInvBank') && $('newInvBank').value.trim()) || 'Manual';
      const rawName = ($('newInvName') && $('newInvName').value.trim()) || '';
      const rawUnits = Number($('newInvUnits') && $('newInvUnits').value) || 1;
      const rawCost = Number($('newInvCost') && $('newInvCost').value);
      const costCurr = ($('newInvCostCurr') && $('newInvCostCurr').value) || 'IDR';
      const taxPct = $('newInvTax') ? Number($('newInvTax').value) : 0;

      if (!(rawCost > 0)) return showToast('Isi total modal beli > 0', false);
      if (type !== 'GOLD' && !rawName) return showToast('Isi nama / kode aset dulu', false);

      const fx = st.market.usdidr;
      const costIdr = costCurr === 'USD' ? Math.round(rawCost * fx) : Math.round(rawCost);
      const costUsd = costCurr === 'USD' ? rawCost : costIdr / fx;
      const isUsd = type === 'ETF' || type === 'CRYPTO';
      // IDX stocks: user enters Lot -> store as shares (lot * 100) so share price matches IDX live quote!
      const units = type === 'STOCK_ID' ? rawUnits * 100 : (type === 'BANK_DEPOSITO' ? 1 : rawUnits);
      const displayName = type === 'GOLD'
        ? `Emas ${rawUnits}g (${bank})`
        : (type === 'STOCK_ID' ? `${rawName.toUpperCase()} (${rawUnits} lot)` : rawName);
      const symbol = type === 'GOLD'
        ? 'XAU'
        : rawName.trim().split(/\s+/)[0].toUpperCase();
      const manualCurPx = Number($('newInvCurPx') && $('newInvCurPx').value) || 0;
      const unitPx = isUsd ? costUsd / units : costIdr / units;
      const curPx = manualCurPx > 0 ? manualCurPx : (ui.liveLookupPrice > 0 ? ui.liveLookupPrice : unitPx);

      const newLotId = `inv-${Date.now()}`;
      pushUndo('Tambah Aset');
      st.investments.unshift({
        id: newLotId,
        asset_type: type,
        asset_symbol: symbol,
        asset_name: displayName,
        bank_or_platform: bank,
        native_currency: isUsd ? 'USD' : 'IDR',
        units,
        buy_price_native: unitPx,
        current_price_native: curPx,
        actual_interest_idr: 0,
        expected_pa_pct: Number($('newInvPa') && $('newInvPa').value) || 8,
        tax_pct: taxPct,
        buy_fx_rate_usdidr: fx,
        cost_basis_idr: costIdr,
        cost_basis_usd: costUsd,
        buy_date: new Date().toISOString().slice(0, 10),
        dividends_idr: 0,
        promo_bonus_idr: 0
      });
      $('addAssetCard').classList.add('hidden');
      renderAll();
      showToast(`Tersimpan: ${displayName}`);
      // Auto-fetch live price & analyze right away when online
      syncAssetPricesAndAnalyze(newLotId).then((res) => {
        if (res.updated > 0) {
          renderAll();
          showToast(`✓ Harga live ${symbol} diperbarui!`, false);
        }
      });
      return;
    }

    // Macro Tab Controls
    if (target.closest('[data-spend-tab]')) {
      ui.spendTab = target.closest('[data-spend-tab]').dataset.spendTab;
      renderAll();
      return;
    }
    if (target.id === 'btnToggleMacroBudget') {
      const cf = computeCashflowMetrics(st);
      const macro = computeMacroAnalysis(st, cf);
      pushUndo('Budget Ratio');
      if (st.settings.macroAppliedBackup) {
        Object.assign(st.settings, st.settings.macroAppliedBackup);
        st.settings.macroAppliedBackup = null;
        showToast('Reverted to your custom budget');
      } else {
        st.settings.macroAppliedBackup = {
          needsPct: st.settings.needsPct,
          lifestylePct: st.settings.lifestylePct,
          investPct: st.settings.investPct,
          bufferPct: st.settings.bufferPct
        };
        st.settings.needsPct = macro.idealRatios.needs;
        st.settings.lifestylePct = macro.idealRatios.lifestyle;
        st.settings.investPct = macro.idealRatios.invest;
        st.settings.bufferPct = macro.idealRatios.buffer;
        showToast('Applied Macro-Safe Budget');
      }
      renderAll();
      return;
    }
    if (target.id === 'btnSaveSettings') {
      pushUndo('Simpan Pengaturan');
      st.settings.paydayDate = Math.min(28, Math.max(1, Number($('setPayday').value) || 25));
      st.settings.expectedGajiIdr = Math.max(0, Number($('setGaji').value) || 15000000);
      st.settings.emergencyFloorIdr = Math.max(0, Number($('setFloor').value) || 0);
      st.settings.notificationMode = $('setNotif').value;
      st.settings.autoDeletePolicy = $('setAutoDel') ? $('setAutoDel').value : 'OFF';
      const pruned = applyAutoDeletePolicy();
      renderAll();
      showToast(pruned > 0 ? `Tersimpan · ${pruned} catatan lama dihapus otomatis` : 'Pengaturan tersimpan', pruned > 0);
      return;
    }
    if (target.id === 'btnExportCsv') {
      const rows = [['Date', 'Type', 'Currency', 'IDR', 'USD', 'FX', 'Category', 'Payment', 'Note']];
      st.transactions.forEach((tx) => rows.push([
        tx.timestamp, tx.type, tx.input_currency, tx.amount_idr, tx.amount_usd.toFixed(2),
        tx.fx_rate_snapshot, tx.category || '', tx.payment_method, tx.note || ''
      ]));
      const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `cashflow-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      showToast('Exported CSV', false);
      return;
    }
    if (target.id === 'btnBackupJson') {
      const json = JSON.stringify(st, null, 2);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      a.download = `cashflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      showToast('Backup JSON diunduh', false);
      return;
    }
    if (target.id === 'btnRestoreJson') {
      const f = $('restoreJsonFile');
      if (f) {
        f.value = '';
        f.onchange = () => {
          const file = f.files && f.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              restoreFromBackupJson(String(reader.result || ''));
              renderAll();
              showToast('✓ Backup berhasil dipulihkan!');
            } catch (_) {
              showToast('File backup tidak valid', false);
            }
          };
          reader.readAsText(file);
        };
        f.click();
      }
      return;
    }
    if (target.id === 'btnResetDemo') {
      resetAllData();
      renderAll();
      showToast('Demo data restored');
    }
  });

  // 3-Second Undo Button
  $('btnUndo').addEventListener('click', () => {
    const lbl = popUndo();
    if (lbl) {
      $('undoToast').classList.add('hidden');
      renderAll();
    }
  });

  // Warm-Resume Auto 1x/Day Refresh (Skipped when offline)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      autoDailySyncIfDue().then((updated) => { if (updated) renderAll(); });
    }
  });
  window.addEventListener('online', () => {
    applyThemeAndHeader();
    autoDailySyncIfDue().then((updated) => { if (updated) renderAll(); });
  });
  window.addEventListener('offline', applyThemeAndHeader);
}

// Instant Frame-1 Boot (Runs auto-delete retention quietly before first paint)
applyAutoDeletePolicy();
bindEvents();
renderAll();
// Post-Frame-1 Auto 1x/Day Market & FX Sync (Silent when offline)
setTimeout(() => { autoDailySyncIfDue().then((u) => { if (u) renderAll(); }); }, 900);
