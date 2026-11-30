'use strict';

/* Direct Supabase repository. Express routes call these functions; there is no
   port/adapter layer. Rows are whole workspace snapshots stored as JSONB. */

const {createClient} = require('@supabase/supabase-js');

const TABLE = 'workspaces';
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{1,24}$/;
const isWorkspace = name =>
  name === 'demo' || name === 'mine' ||
  (typeof name === 'string' && name.startsWith('mine:') && DEVICE_ID_RE.test(name.slice(5)));

const httpError = (message, status = 400) => Object.assign(new Error(message), {status});
const check = name => {
  if (!isWorkspace(name)) {
    throw httpError(`Unknown workspace "${name}". Use "mine", "demo" or "mine:<device-id>".`, 404);
  }
};

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const now = () => new Date().toISOString();
const bytes = value => value == null ? 0 : Buffer.byteLength(JSON.stringify(value));
const count = (state, key) => Array.isArray(state && state[key]) ? state[key].length : 0;
const ADJ_ID_RE = /^ADJ-(\d+)$/;

/* Stock removals are an audit trail, not disposable cart data. A browser that
   has not loaded the audit code yet would otherwise overwrite the whole
   snapshot and erase who removed stock. Keep stored records on every PUT. */
const mergeAuditTrail = (incoming, existing) => {
  if (!isObject(incoming) || !isObject(existing)) return incoming;
  const stored = Array.isArray(existing.stockLogs) ? existing.stockLogs : [];
  if (!stored.length) return incoming;

  const sent = Array.isArray(incoming.stockLogs) ? incoming.stockLogs : [];
  const merged = [];
  const seen = new Set();
  const push = log => {
    const key = log && log.id ? String(log.id) : `row-${merged.length}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(log);
  };
  stored.forEach(push); // stored copy wins; audit records are immutable
  sent.forEach(push);  // only genuinely new records are added
  merged.sort((a, b) =>
    (Number(b && b.ts) || 0) - (Number(a && a.ts) || 0) ||
    String(b && b.id || '').localeCompare(String(a && a.id || ''))
  );

  const next = {...incoming, stockLogs: merged};
  const counters = isObject(incoming.counters) ? {...incoming.counters} : {};
  const maxAdjustment = merged.reduce((n, log) => {
    const match = ADJ_ID_RE.exec(String(log && log.id || ''));
    return match ? Math.max(n, Number(match[1])) : n;
  }, Number(counters.adjustment) || 0);
  if (maxAdjustment > (Number(counters.adjustment) || 0)) counters.adjustment = maxAdjustment;
  next.counters = counters;
  return next;
};

function fail(error, action) {
  if (!error) return;
  const status = error.status === 401 || error.status === 403 ? 502
    : error.status && error.status >= 400 && error.status < 500 ? 400
      : 500;
  throw Object.assign(new Error(`Supabase ${action} failed: ${error.message || error.code || 'unknown error'}`), {status});
}

/* Shared "mine" and "demo" first, then old device workspaces in stable order. */
const workspaceNames = records => {
  const names = new Set(['mine', 'demo', ...(records || []).map(r => r.name).filter(isWorkspace)]);
  const rank = name => name === 'demo' ? 0 : name === 'mine' ? 1 : 2;
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
};

function createDb(config) {
  const client = config.client || createClient(config.url, config.key, {
    auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false}
  });

  async function selectRow(columns, name) {
    const {data, error} = await client.from(TABLE).select(columns).eq('name', name).maybeSingle();
    fail(error, 'select');
    return data || null;
  }

  async function upsert(row) {
    const {error} = await client.from(TABLE).upsert(row, {onConflict: 'name'});
    fail(error, 'upsert');
  }

  async function init() {
    /* The table must exist first; run supabase/schema.sql in the SQL Editor.
       This read verifies the URL, key and table all work. */
    const {error} = await client.from(TABLE).select('name').limit(1);
    fail(error, 'connection check');
    return {ok: true, table: TABLE};
  }

  async function getState(name) {
    check(name);
    const row = await selectRow('state, state_updated_at', name);
    return {state: row && isObject(row.state) ? row.state : null, updatedAt: row?.state_updated_at || null};
  }

  async function setState(name, state) {
    check(name);
    const row = await selectRow('state', name);
    const nextState = mergeAuditTrail(state, row && row.state);
    const at = now();
    await upsert({name, state: nextState, state_updated_at: at});
    return {updatedAt: at, bytes: bytes(nextState)};
  }

  async function getSession(name) {
    check(name);
    const row = await selectRow('session, session_updated_at', name);
    return {
      session: row && isObject(row.session) ? row.session : null,
      updatedAt: row?.session_updated_at || null
    };
  }

  async function setSession(name, session) {
    check(name);
    const at = now();
    await upsert({name, session, session_updated_at: at});
    return {updatedAt: at};
  }

  async function clearSession(name) {
    check(name);
    await upsert({name, session: null, session_updated_at: null});
    return {cleared: true};
  }

  async function resetWorkspace(name) {
    check(name);
    await upsert({name, state: null, session: null, state_updated_at: null, session_updated_at: null});
    return {reset: true};
  }

  async function listWorkspaces() {
    const {data, error} = await client.from(TABLE)
      .select('name, state, session, state_updated_at, session_updated_at');
    fail(error, 'list');
    const byName = new Map((data || []).map(row => [row.name, row]));
    return workspaceNames(data || []).map(name => {
      const row = byName.get(name);
      return {
        name,
        hasState: !!isObject(row?.state),
        hasSession: !!isObject(row?.session),
        stateUpdatedAt: row?.state_updated_at || null,
        sessionUpdatedAt: row?.session_updated_at || null,
        bytes: bytes(row?.state)
      };
    });
  }

  async function meta(name) {
    check(name);
    const row = await selectRow('name, state, state_updated_at, session_updated_at', name);
    const state = row && isObject(row.state) ? row.state : null;
    return {
      workspace: name,
      version: state && state.v != null ? state.v : null,
      stateUpdatedAt: row?.state_updated_at || null,
      sessionUpdatedAt: row?.session_updated_at || null,
      bytes: bytes(state),
      records: {
        products: count(state, 'products'),
        sales: count(state, 'sales'),
        accounts: count(state, 'accounts'),
        removalRequests: count(state, 'requests'),
        stockRequests: count(state, 'stockRequests'),
        productRequests: count(state, 'productRequests'),
        dailySales: count(state, 'dailySales'),
        stockAdjustments: count(state, 'stockLogs'),
        deliveries: count(state, 'deliveries'),
        shares: count(state, 'shares')
      }
    };
  }

  return {init, getState, setState, getSession, setSession, clearSession,
    resetWorkspace, listWorkspaces, meta, client};
}

module.exports = {createDb, isWorkspace, httpError, DEVICE_ID_RE, TABLE};
