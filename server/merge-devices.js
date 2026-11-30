'use strict';

/* One-off migration: merge every old mine:<device-id> workspace into the
   shared "mine" workspace. Run with: npm.cmd run merge:devices

   Records are added by email/id; duplicates already in "mine" are kept as-is.
   Counters use the highest value so IDs are never reused. */

const {loadConfig} = require('./config');
const {createDb} = require('./db');

const COLLECTIONS = [
  'accounts', 'products', 'sales', 'requests', 'stockRequests',
  'productRequests', 'dailySales', 'stockLogs', 'deliveries', 'shares'
];

const recordKey = (name, row) => {
  if (!row || typeof row !== 'object') return '';
  if (name === 'accounts') return String(row.email || '').toLowerCase();
  return String(row.id != null ? row.id : '');
};

function mergeState(target, source) {
  const out = target && typeof target === 'object' ? {...target} : {};
  for (const name of COLLECTIONS) {
    const keep = Array.isArray(out[name]) ? out[name] : [];
    const incoming = Array.isArray(source && source[name]) ? source[name] : [];
    const seen = new Set(keep.map(row => recordKey(name, row)).filter(Boolean));
    const added = incoming.filter(row => {
      const key = recordKey(name, row);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (added.length) out[name] = keep.concat(added);
  }

  out.counters = {...((target && target.counters) || {})};
  for (const [key, value] of Object.entries((source && source.counters) || {})) {
    const next = Number(value);
    if (Number.isFinite(next) && next > Number(out.counters[key] || 0)) {
      out.counters[key] = next;
    }
  }
  out.v = Math.max(Number(out.v || 0), Number((source && source.v) || 0), 3);
  return out;
}

(async () => {
  const db = createDb(loadConfig());
  await db.init();

  const current = await db.getState('mine');
  const before = current.state && typeof current.state === 'object' ? current.state : {};
  let merged = before;
  let scanned = 0;

  for (const row of await db.listWorkspaces()) {
    if (!row.name.startsWith('mine:')) continue;
    scanned += 1;
    const device = await db.getState(row.name);
    if (device.state && typeof device.state === 'object') {
      merged = mergeState(merged, device.state);
    }
  }

  if (!scanned) {
    console.log('No old mine:<device-id> workspaces found. Shared "mine" is already current.');
    return;
  }
  if (JSON.stringify(merged) === JSON.stringify(before)) {
    console.log(`Checked ${scanned} device workspace(s); shared "mine" already had every record.`);
    return;
  }

  const result = await db.setState('mine', merged);
  console.log(`Merged ${scanned} device workspace(s) into shared "mine" (${result.bytes} bytes).`);
  console.log('Merge complete.');
})().catch(err => {
  console.error('Merge failed:', err.message);
  if (/permission denied/i.test(err.message)) {
    console.error('Run the updated supabase/schema.sql in the SQL Editor to grant service_role access.');
  }
  process.exitCode = 1;
});
