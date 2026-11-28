'use strict';

/* Verify the MySQL adapter obeys the same port contract using a fake
   `mysql2/promise` pool. No live MySQL server is needed for this test. */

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
  async execute(sql, params = []) {
    this.calls.push({sql, params});
    if (/CREATE TABLE|INSERT IGNORE|UPDATE/.test(sql)) return [{affectedRows: 1}, []];
    if (/SELECT state, state_updated_at/.test(sql)) {
      return [[{state: JSON.stringify({v: 3}), state_updated_at: '2026-01-01T00:00:00.000Z'}], []];
    }
    if (/SELECT name, state, session/.test(sql)) {
      return [[{
        name: 'mine',
        state: JSON.stringify({v: 3}),
        session: null,
        state_updated_at: '2026-01-01T00:00:00.000Z'
      }], []];
    }
    return [[], []];
  }
  async end() { this.ended = true; }
}

/* Stub `mysql2/promise` before the adapter is loaded. */
const mysqlPath = require.resolve('mysql2/promise');
require.cache[mysqlPath] = {id: mysqlPath, filename: mysqlPath, loaded: true, exports: {createPool: config => new FakePool(config)}};
const {createMysqlRepository} = require('../adapters/outbound/mysqlRepository');

test('mysql adapter parses the connection URL and seeds both workspaces', async () => {
  const repo = createMysqlRepository('mysql://app:secret@db.local:3307/pharma');
  assert.equal(lastPool.config.host, 'db.local');
  assert.equal(lastPool.config.port, 3307);
  assert.equal(lastPool.config.user, 'app');
  assert.equal(lastPool.config.password, 'secret');
  assert.equal(lastPool.config.database, 'pharma');

  await repo.init();
  assert.match(lastPool.calls[0].sql, /CREATE TABLE IF NOT EXISTS workspaces/);
  const inserts = lastPool.calls.filter(c => /INSERT IGNORE/.test(c.sql));
  assert.deepEqual(inserts.map(c => c.params[0]), ['mine', 'demo']);
});

test('mysql adapter writes and reads state through the port', async () => {
  const repo = createMysqlRepository('mysql://root@localhost/pharma');
  const saved = await repo.setState('mine', {v: 3, sales: []});
  const call = lastPool.calls.at(-1);
  assert.match(call.sql, /UPDATE workspaces SET state = \?, state_updated_at = \?/);
  assert.equal(JSON.parse(call.params[0]).v, 3);
  assert.equal(call.params[2], 'mine');
  assert.equal(saved.updatedAt, call.params[1]);

  const loaded = await repo.getState('mine');
  assert.deepEqual(loaded.state, {v: 3});
  assert.equal(loaded.updatedAt, '2026-01-01T00:00:00.000Z');
});

test('mysql adapter clears sessions and closes the pool', async () => {
  const repo = createMysqlRepository('mysql://root@localhost/pharma');
  await repo.clearSession('demo');
  assert.match(lastPool.calls.at(-1).sql, /session = NULL/);
  await repo.close();
  assert.equal(lastPool.ended, true);
});

test('mysql adapter rejects a non-mysql URL and a missing URL', () => {
  assert.throws(() => createMysqlRepository(''), /DATABASE_URL/);
  assert.throws(() => createMysqlRepository('postgres://localhost/pharma'), /mysql:\/\//);
});
