'use strict';

/* ============================================================
   DOMAIN — workspace rules (pure, no I/O, no Express, no pg)
   ------------------------------------------------------------
   The innermost layer. Both the JSON and PostgreSQL adapters
   use these helpers, so the meaning of a workspace is identical
   no matter which database is plugged in.
   ============================================================ */

const WORKSPACES = ['mine', 'demo'];
const SCHEMA_VERSION = 1;

const emptyWorkspace = () => ({
  state: null,
  session: null,
  stateUpdatedAt: null,
  sessionUpdatedAt: null
});

const emptyDb = () => ({
  version: SCHEMA_VERSION,
  workspaces: Object.fromEntries(WORKSPACES.map(name => [name, emptyWorkspace()]))
});

const isWorkspace = name => WORKSPACES.includes(name);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = value => JSON.parse(JSON.stringify(value));

/* Repairs stored data from older/partial records before the app sees it. */
function normalise(parsed) {
  const db = emptyDb();
  if (!isObject(parsed)) return db;
  for (const name of WORKSPACES) {
    const src = isObject(parsed.workspaces) ? parsed.workspaces[name] : null;
    if (!isObject(src)) continue;
    db.workspaces[name] = {
      state: isObject(src.state) ? src.state : null,
      session: isObject(src.session) ? src.session : null,
      stateUpdatedAt: typeof src.stateUpdatedAt === 'string' ? src.stateUpdatedAt : null,
      sessionUpdatedAt: typeof src.sessionUpdatedAt === 'string' ? src.sessionUpdatedAt : null
    };
  }
  return db;
}

const count = (state, key) => Array.isArray(state && state[key]) ? state[key].length : 0;
const bytes = value => value == null ? 0 : Buffer.byteLength(JSON.stringify(value));

/* Derived record counts, shared by every adapter's meta() method. */
function metaFor(workspace, record) {
  const state = record && record.state;
  return {
    workspace,
    version: isObject(state) && state.v != null ? state.v : null,
    stateUpdatedAt: record && record.stateUpdatedAt || null,
    sessionUpdatedAt: record && record.sessionUpdatedAt || null,
    bytes: bytes(state),
    records: {
      products: count(state, 'products'),
      sales: count(state, 'sales'),
      accounts: count(state, 'accounts'),
      removalRequests: count(state, 'requests'),
      stockRequests: count(state, 'stockRequests'),
      productRequests: count(state, 'productRequests'),
      dailySales: count(state, 'dailySales'),
      deliveries: count(state, 'deliveries'),
      shares: count(state, 'shares')
    }
  };
}

function summaryFor(workspace, record) {
  return {
    name: workspace,
    hasState: !!(record && isObject(record.state)),
    hasSession: !!(record && isObject(record.session)),
    stateUpdatedAt: record && record.stateUpdatedAt || null,
    sessionUpdatedAt: record && record.sessionUpdatedAt || null,
    bytes: bytes(record && record.state)
  };
}

module.exports = {
  WORKSPACES, SCHEMA_VERSION,
  emptyWorkspace, emptyDb, isWorkspace, isObject, clone, normalise,
  metaFor, summaryFor, bytes
};
