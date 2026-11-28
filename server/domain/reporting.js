'use strict';

/* ============================================================
   DOMAIN — read-only report rules (pure functions)
   ------------------------------------------------------------
   Mirrors the selectors in src/business/business.js so the API
   can answer questions about a workspace without downloading
   the whole snapshot. No database or framework imports.
   ============================================================ */

const COST_RATE = 0.6; // same assumption as the browser app when cost is missing
const pad2 = n => String(n).padStart(2, '0');
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const arr = value => Array.isArray(value) ? value : [];
const dayKey = ts => {
  const d = new Date(Number(ts));
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const costOf = sale => sale.cogs != null ? Number(sale.cogs) : Number(sale.total) * COST_RATE;

function salesReport(state, period = 'month', value = '') {
  period = ['day', 'month', 'year', 'all'].includes(period) ? period : 'month';
  const now = new Date();
  const today = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  if (period === 'day') value = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : today;
  else if (period === 'month') value = /^\d{4}-\d{2}$/.test(value) ? value : today.slice(0, 7);
  else if (period === 'year') value = /^\d{4}$/.test(value) ? value : today.slice(0, 4);
  else value = '';

  const inPeriod = arr(state && state.sales).filter(s => {
    const key = dayKey(s.ts);
    if (period === 'day') return key === value;
    if (period === 'month') return key.slice(0, 7) === value;
    if (period === 'year') return key.slice(0, 4) === value;
    return true;
  }).sort((a, b) => Number(b.ts) - Number(a.ts));

  const live = inPeriod.filter(s => s.st !== 'removed');
  const removed = inPeriod.filter(s => s.st === 'removed');
  const gross = live.reduce((a, s) => a + Number(s.total), 0);
  const cogs = live.reduce((a, s) => a + costOf(s), 0);

  const breakdown = [];
  if (period !== 'day') {
    const len = period === 'month' ? 10 : period === 'year' ? 7 : 4;
    const groups = {};
    live.forEach(s => {
      const key = dayKey(s.ts).slice(0, len);
      if (!groups[key]) groups[key] = {key, total: 0, count: 0};
      groups[key].total += Number(s.total);
      groups[key].count += 1;
    });
    Object.keys(groups).sort().forEach(key => {
      breakdown.push({key, label: groups[key].key, total: round2(groups[key].total), count: groups[key].count});
    });
  }

  return {
    period, value,
    summary: {
      transactions: live.length,
      gross: round2(gross),
      cogs: round2(cogs),
      profit: round2(gross - cogs),
      average: live.length ? round2(gross / live.length) : 0,
      removedCount: removed.length,
      removedValue: round2(removed.reduce((a, s) => a + Number(s.total), 0))
    },
    rows: inPeriod.map(s => ({
      id: s.id, ts: s.ts, date: dayKey(s.ts), itemText: s.itemText,
      total: Number(s.total), cogs: Number(s.cogs || 0), pay: s.pay,
      by: s.by, byEmail: s.byEmail || '', st: s.st
    })),
    breakdown
  };
}

function analytics(state, options = {}) {
  const range = ['week', 'month', 'quarter', 'half', 'year', 'custom'].includes(options.range) ? options.range : 'month';
  const start = (() => {
    if (range === 'custom') {
      return options.from ? new Date(`${options.from}T00:00:00`).getTime() : 0;
    }
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    if (range === 'week') d.setDate(d.getDate() - 6);
    else {
      const months = {month: 1, quarter: 3, half: 6, year: 12}[range] || 1;
      d.setMonth(d.getMonth() - months);
    }
    return d.getTime();
  })();
  const end = range === 'custom' && options.to
    ? new Date(`${options.to}T23:59:59.999`).getTime()
    : Infinity;
  const inRange = ts => Number(ts) >= start && Number(ts) <= end;

  const sales = arr(state && state.sales).filter(s => inRange(s.ts));
  const live = sales.filter(s => s.st !== 'removed');
  const total = live.reduce((a, s) => a + Number(s.total), 0);
  const cogs = live.reduce((a, s) => a + costOf(s), 0);
  const requests = arr(state && state.requests);
  const byDay = {};
  live.forEach(s => {
    const key = dayKey(s.ts);
    if (!byDay[key]) byDay[key] = {date: key, sales: 0, profit: 0, count: 0};
    byDay[key].sales = round2(byDay[key].sales + Number(s.total));
    byDay[key].profit = round2(byDay[key].profit + Number(s.total) - costOf(s));
    byDay[key].count += 1;
  });

  return {
    range, from: range === 'custom' ? (options.from || null) : new Date(start).toISOString(),
    to: range === 'custom' ? (options.to || null) : new Date().toISOString(),
    summary: {
      sales: round2(total),
      cost: round2(cogs),
      profit: round2(total - cogs),
      transactions: live.length,
      removedSales: round2(sales.filter(s => s.st === 'removed').reduce((a, s) => a + Number(s.total), 0)),
      pendingRemovals: requests.filter(r => r.st === 'pending' && inRange(r.ts)).length,
      approvedRemovals: requests.filter(r => r.st === 'approved' && inRange(r.decidedTs || r.ts)).length
    },
    byDay: Object.keys(byDay).sort().map(key => byDay[key])
  };
}

const COLLECTIONS = {
  products: 'products',
  sales: 'sales',
  accounts: 'accounts',
  requests: 'requests',
  'stock-requests': 'stockRequests',
  'product-requests': 'productRequests',
  'daily-sales': 'dailySales',
  deliveries: 'deliveries',
  shares: 'shares'
};

function collection(state, name) {
  const key = COLLECTIONS[name];
  return key ? arr(state && state[key]) : null;
}

module.exports = {salesReport, analytics, collection, collectionNames: Object.keys(COLLECTIONS), round2};
