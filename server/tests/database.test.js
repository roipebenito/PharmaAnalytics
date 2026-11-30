'use strict';

/* Direct Supabase layer tests using a small fake client — no network needed. */

const test = require('node:test');
const assert = require('node:assert/strict');
const {createDb, isWorkspace} = require('../db');
const {loadConfig} = require('../config');
const {salesReport} = require('../reports');

function fakeClient(initial = []) {
  const rows = new Map(initial.map(row => [row.name, {...row}]));
  const calls = [];

  function execute(q) {
    calls.push(q);
    if (q.op === 'select') {
      let data = [...rows.values()];
      if (q.filters.length) {
        data = data.filter(row => q.filters.every(([col, value]) => row[col] === value));
      }
      if (q.limit) data = data.slice(0, q.limit);
      return {data: q.single ? (data[0] || null) : data, error: null};
    }
    if (q.op === 'upsert' || q.op === 'insert') {
      rows.set(q.row.name, {...(rows.get(q.row.name) || {}), ...q.row});
      return {error: null};
    }
    return {data: [], error: null};
  }

  const client = {
    calls,
    rows,
    from(table) {
      const q = {table, op: null, row: null, opts: null, filters: [], columns: '', limit: 0, single: false};
      const api = {
        select(columns) { q.op = 'select'; q.columns = columns; return api; },
        insert(row) { q.op = 'insert'; q.row = row; return api; },
        upsert(row, opts) { q.op = 'upsert'; q.row = row; q.opts = opts; return api; },
        eq(col, value) { q.filters.push([col, value]); return api; },
        limit(n) { q.limit = n; return api; },
        maybeSingle() { q.single = true; return Promise.resolve(execute(q)); },
        then(resolve, reject) { return Promise.resolve(execute(q)).then(resolve, reject); }
      };
      return api;
    }
  };
  return client;
}

test('config requires a Supabase URL and service key', () => {
  const config = loadConfig({
    SUPABASE_URL: 'https://abc123.supabase.co/',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    PORT: '8080'
  });
  assert.equal(config.url, 'https://abc123.supabase.co');
  assert.equal(config.key, 'service-key');
  assert.equal(config.port, 8080);

  assert.throws(
    () => loadConfig({SUPABASE_URL: 'https://example.com', SUPABASE_SERVICE_ROLE_KEY: ''}),
    /SUPABASE_URL/
  );
  assert.throws(
    () => loadConfig({SUPABASE_URL: 'https://abc123.supabase.co', SUPABASE_SERVICE_ROLE_KEY: ''}),
    /SUPABASE_SERVICE_ROLE_KEY/
  );
});

test('init verifies the workspaces table through Supabase', async () => {
  const client = fakeClient();
  const db = createDb({client});
  const result = await db.init();
  assert.deepEqual(result, {ok: true, table: 'workspaces'});
  assert.equal(client.calls[0].op, 'select');
  assert.equal(client.calls[0].table, 'workspaces');
  assert.equal(client.calls[0].limit, 1);
});

test('db validates device names and upserts state/session snapshots', async () => {
  const client = fakeClient();
  const db = createDb({client});
  const device = 'mine:aaaaaaaaaaaaaaaaaaaaaaaa';

  assert.equal(isWorkspace(device), true);
  assert.equal(isWorkspace('mine:bad id'), false);

  const saved = await db.setState(device, {v: 3, sales: [], accounts: []});
  const stateCall = client.calls.at(-1);
  assert.equal(stateCall.op, 'upsert');
  assert.equal(stateCall.opts.onConflict, 'name');
  assert.equal(stateCall.row.name, device);
  assert.equal(stateCall.row.state.v, 3);
  assert.equal(saved.updatedAt, stateCall.row.state_updated_at);
  assert.equal(saved.bytes > 0, true);

  const loaded = await db.getState(device);
  assert.equal(loaded.state.v, 3);

  await db.setSession(device, {email: 'roi.creator@gmail.com'});
  const session = await db.getSession(device);
  assert.equal(session.session.email, 'roi.creator@gmail.com');

  await assert.rejects(() => db.getState('../etc'), err => err.status === 404);
});

test('state saves preserve the shared stock audit trail from older clients', async () => {
  const client = fakeClient([{
    name: 'mine',
    state: {
      v: 3,
      accounts: [],
      stockLogs: [{
        id: 'ADJ-004', item: 'Paracetamol', amount: -20, before: 20, after: 0,
        by: 'Roi', byEmail: 'roi.creator@gmail.com', role: 'creator',
        note: 'Expired stock deleted', ts: 2000
      }]
    }
  }]);
  const db = createDb({client});

  // An older browser does not even know stockLogs exists.
  await db.setState('mine', {v: 3, accounts: [{email: 'kyla.creator@gmail.com'}]});
  const afterOldClient = (await db.getState('mine')).state;
  assert.equal(afterOldClient.stockLogs.length, 1);
  assert.equal(afterOldClient.stockLogs[0].by, 'Roi');
  assert.equal(afterOldClient.stockLogs[0].note, 'Expired stock deleted');
  assert.equal(afterOldClient.counters.adjustment, 4);

  // A second owner records another deletion; both names must survive.
  await db.setState('mine', {
    v: 3,
    accounts: [],
    stockLogs: [{
      id: 'ADJ-005', item: 'Ibuprofen', amount: -8, before: 8, after: 0,
      by: 'Kyla', byEmail: 'kyla.creator@gmail.com', role: 'creator',
      note: 'Damaged stock deleted', ts: 3000
    }]
  });
  const afterBoth = (await db.getState('mine')).state;
  assert.deepEqual(afterBoth.stockLogs.map(l => l.id), ['ADJ-005', 'ADJ-004']);
  assert.deepEqual(afterBoth.stockLogs.map(l => l.by), ['Kyla', 'Roi']);
  assert.equal(afterBoth.counters.adjustment, 5);
});

test('clearing a session keeps the saved accounts/state', async () => {
  const client = fakeClient();
  const db = createDb({client});
  await db.setState('mine:bbbbbbbbbbbbbbbbbbbbbbbb', {v: 4, accounts: [{email: 'a.admin@gmail.com'}]});
  const name = 'mine:bbbbbbbbbbbbbbbbbbbbbbbb';

  await db.clearSession(name);
  const state = await db.getState(name);
  assert.equal(state.state.accounts.length, 1);

  await db.resetWorkspace(name);
  const reset = await db.getState(name);
  assert.equal(reset.state, null);
});

test('workspace list contains fixed names plus device workspaces', async () => {
  const client = fakeClient([
    {name: 'mine:cccccccccccccccccccccccc', state: {v: 1}, session: null}
  ]);
  const db = createDb({client});
  const list = await db.listWorkspaces();
  assert.deepEqual(list.map(w => w.name), ['demo', 'mine', 'mine:cccccccccccccccccccccccc']);
  assert.equal(list[2].hasState, true);
  assert.equal(list[2].hasSession, false);
});

test('reports still calculate the same sales summary', () => {
  const report = salesReport({
    sales: [
      {id: 'SL-1', ts: Date.now(), total: 200, cogs: 120, st: 'ok'},
      {id: 'SL-2', ts: Date.now(), total: 50, cogs: 30, st: 'removed'}
    ],
    requests: []
  }, 'all');
  assert.equal(report.summary.transactions, 1);
  assert.equal(report.summary.profit, 80);
  assert.equal(report.summary.removedCount, 1);
});
