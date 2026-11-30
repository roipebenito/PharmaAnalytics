'use strict';

/* Route-level test: Express -> Supabase-shaped client -> saved account. */

const test = require('node:test');
const assert = require('node:assert/strict');
const {createApp} = require('../app');

function fakeClient() {
  const rows = new Map();
  return {
    from(table) {
      const q = {table, op: null, row: null, filters: []};
      const api = {
        select() { q.op = 'select'; return api; },
        upsert(row, opts) { q.op = 'upsert'; q.row = row; q.opts = opts; return api; },
        eq(col, value) { q.filters.push([col, value]); return api; },
        limit() { return api; },
        maybeSingle() {
          const row = rows.get(q.filters[0]?.[1]);
          return Promise.resolve({data: row || null, error: null});
        },
        then(resolve, reject) {
          let result;
          if (q.op === 'select') {
            let data = [...rows.values()];
            if (q.filters.length) {
              data = data.filter(row => q.filters.every(([col, value]) => row[col] === value));
            }
            result = {data, error: null};
          } else {
            rows.set(q.row.name, {...(rows.get(q.row.name) || {}), ...q.row});
            result = {error: null};
          }
          return Promise.resolve(result).then(resolve, reject);
        }
      };
      return api;
    }
  };
}

const jsonHeaders = {'Content-Type': 'application/json'};
const request = (base, path, options = {}) =>
  fetch(base + path, {headers: jsonHeaders, ...options}).then(async res => {
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; }
    catch { body = text; }
    return {status: res.status, body};
  });

test('accounts saved through /api are stored and read back', async () => {
  const app = await createApp({client: fakeClient()});
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const name = 'mine:' + 'a'.repeat(24);

  try {
    const health = await request(base, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.version, '3.0.0');
    assert.equal(health.body.database, 'supabase');

    for (const privatePath of ['/server/data/pharma.json', '/package.json', '/.env']) {
      const hidden = await request(base, privatePath);
      assert.equal(hidden.status, 404, `${privatePath} must not be public`);
    }
    const page = await request(base, '/index.html');
    assert.equal(page.status, 200);

    const state = {
      v: 1,
      accounts: [{email: 'a.admin@gmail.com', name: 'Anna', role: 'admin'}],
      stockLogs: [{id: 'ADJ-001', item: 'Paracetamol', amount: -5, before: 10, after: 5, by: 'Anna', role: 'admin', note: 'Damaged stock', ts: Date.now()}]
    };
    const saved = await request(base, `/api/workspaces/${name}/state`, {
      method: 'PUT', body: JSON.stringify({state})
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.ok, true);
    assert.ok(saved.body.updatedAt, 'state PUT returns the timestamp used by live refresh');

    const loaded = await request(base, `/api/workspaces/${name}/state`);
    assert.equal(loaded.body.state.accounts.length, 1);
    assert.equal(loaded.body.state.accounts[0].email, 'a.admin@gmail.com');
    assert.equal(loaded.body.updatedAt, saved.body.updatedAt);

    const meta = await request(base, `/api/workspaces/${name}/meta`);
    assert.equal(meta.body.records.accounts, 1);
    assert.equal(meta.body.records.stockAdjustments, 1);
    const audit = await request(base, `/api/workspaces/${name}/collections/stock-adjustments`);
    assert.equal(audit.body.count, 1);
    assert.equal(audit.body.rows[0].note, 'Damaged stock');

    const signedIn = await request(base, `/api/workspaces/${name}/session`, {
      method: 'PUT', body: JSON.stringify({session: {email: 'a.admin@gmail.com'}})
    });
    assert.equal(signedIn.status, 200);
    assert.ok(signedIn.body.updatedAt);

    const session = await request(base, `/api/workspaces/${name}/session`);
    assert.equal(session.body.session.email, 'a.admin@gmail.com');
    assert.equal(session.body.updatedAt, signedIn.body.updatedAt);

    const signedOut = await request(base, `/api/workspaces/${name}/session`, {method: 'DELETE'});
    assert.equal(signedOut.status, 200);
    const empty = await request(base, `/api/workspaces/${name}/session`);
    assert.equal(empty.body.session, null);

    /* The account survived the sign-out because only the session was cleared. */
    const stillThere = await request(base, `/api/workspaces/${name}/collections/accounts`);
    assert.equal(stillThere.body.count, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
