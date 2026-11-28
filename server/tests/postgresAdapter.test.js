'use strict';

/* Verify the PostgreSQL adapter obeys the same port contract using a fake
   `pg` Pool. No live Postgres server is needed for this test. */

const test = require('node:test');
const assert = require('node:assert/strict');

let lastPool = null;
class FakePool {
  constructor(config) {
    this.config = config;
    this.calls = [];
    this.ended = false;
    lastPool = this;
  }
  async query(sql, params = []) {
    this.calls.push({sql, params});
    if (/CREATE TABLE|INSERT INTO|UPDATE/.test(sql)) return {rows: []};
    if (/SELECT state, state_updated_at/.test(sql)) {
      return {rows: [{state: {v: 3}, state_updated_at: '2026-01-01T00:00:00Z'}]};
    }
    if (/SELECT name, state, session/.test(sql)) {
      return {rows: [{name: 'mine', state: {v: 3}, session: null, state_updated_at: '2026-01-01T00:00:00Z'}]};
    }
    return {rows: []};
  }
  async end() { this.ended = true; }
}

/* Stub `pg` before the adapter is loaded. */
const pgPath = require.resolve('pg');
require.cache[pgPath] = {id: pgPath, filename: pgPath, loaded: true, exports: {Pool: FakePool}};
const {createPostgresRepository} = require('../adapters/outbound/postgresRepository');

test('postgres adapter creates its table and seeds both workspaces', async () => {
  const repo = createPostgresRepository('postgres://user:pass@localhost:5432/pharma', 'public');
  await repo.init();
  assert.match(lastPool.calls[0].sql, /CREATE TABLE IF NOT EXISTS public\.workspaces/);
  const inserts = lastPool.calls.filter(c => /INSERT INTO/.test(c.sql));
  assert.deepEqual(inserts.map(c => c.params[0]), ['mine', 'demo']);
});

test('postgres adapter writes and reads state through the port', async () => {
  const repo = createPostgresRepository('postgres://localhost/pharma');
  const saved = await repo.setState('mine', {v: 3, sales: []});
  assert.match(lastPool.calls.at(-1).sql, /UPDATE public\.workspaces SET state = \$2::jsonb/);
  assert.equal(JSON.parse(lastPool.calls.at(-1).params[1]).v, 3);
  assert.equal(saved.updatedAt, lastPool.calls.at(-1).params[2]);

  const loaded = await repo.getState('mine');
  assert.deepEqual(loaded.state, {v: 3});
  assert.equal(loaded.updatedAt, '2026-01-01T00:00:00.000Z');
});

test('postgres adapter clears sessions and closes the pool', async () => {
  const repo = createPostgresRepository('postgres://localhost/pharma');
  await repo.clearSession('demo');
  assert.match(lastPool.calls.at(-1).sql, /session = NULL/);
  await repo.close();
  assert.equal(lastPool.ended, true);
});
