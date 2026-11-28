'use strict';

/* Small proof of the hexagonal design: the application service works with a
   fake repository that implements the port, with no Express and no database. */

const test = require('node:test');
const assert = require('node:assert/strict');
const {createWorkspaceService} = require('../application/workspaceService');
const {DomainError} = require('../domain/errors');
const {loadConfig} = require('../infrastructure/config');

function fakeRepository() {
  const data = {
    mine: {state: null, session: null, stateUpdatedAt: null, sessionUpdatedAt: null},
    demo: {state: null, session: null, stateUpdatedAt: null, sessionUpdatedAt: null}
  };
  return {
    data,
    async init() {},
    async getState(name) { return {state: data[name].state, updatedAt: data[name].stateUpdatedAt}; },
    async setState(name, state) {
      data[name].state = state;
      data[name].stateUpdatedAt = '2026-01-01T00:00:00.000Z';
      return {updatedAt: data[name].stateUpdatedAt, bytes: 10};
    },
    async getSession(name) { return {session: data[name].session, updatedAt: data[name].sessionUpdatedAt}; },
    async setSession(name, session) { data[name].session = session; return {updatedAt: '2026-01-01T00:00:00.000Z'}; },
    async clearSession(name) { data[name].session = null; return {cleared: true}; },
    async resetWorkspace(name) { data[name] = {state: null, session: null, stateUpdatedAt: null, sessionUpdatedAt: null}; return {reset: true}; },
    async listWorkspaces() { return Object.keys(data).map(name => ({name})); },
    async meta(name) { return {workspace: name, records: {sales: (data[name].state || {}).sales?.length || 0}}; }
  };
}

test('service runs against any repository that implements the port', async () => {
  const repo = fakeRepository();
  const service = createWorkspaceService(repo);

  await service.saveState('mine', {state: {v: 3, sales: [{id: 'SL-1', total: 100, cogs: 60, st: 'ok', ts: Date.now()}]}});
  assert.equal(repo.data.mine.state.v, 3);

  await service.saveSession('mine', {session: {email: 'roi.creator@gmail.com', role: 'creator'}});
  assert.equal((await service.getSession('mine')).session.role, 'creator');

  await service.clearSession('mine');
  assert.equal((await service.getSession('mine')).session, null);
});

test('service validates workspace names and payloads', async () => {
  const service = createWorkspaceService(fakeRepository());
  await assert.rejects(() => service.getState('unknown'), err => err instanceof DomainError && err.status === 404);
  await assert.rejects(() => service.saveState('mine', {}), err => err instanceof DomainError && err.status === 400);
});

test('reporting stays in the domain layer', async () => {
  const service = createWorkspaceService(fakeRepository());
  const now = Date.now();
  await service.saveState('demo', {state: {
    sales: [
      {id: 'SL-1', ts: now, total: 200, cogs: 120, st: 'ok', itemText: 'A'},
      {id: 'SL-2', ts: now, total: 50, cogs: 30, st: 'removed', itemText: 'B'}
    ],
    requests: []
  }});
  const report = await service.salesReport('demo', 'all');
  assert.equal(report.summary.transactions, 1);
  assert.equal(report.summary.profit, 80);
  assert.equal(report.summary.removedCount, 1);
});

test('config picks the adapter from the environment', () => {
  assert.equal(loadConfig({}).adapter, 'json');
  assert.equal(loadConfig({DATABASE_URL: 'postgres://localhost/pharma'}).adapter, 'postgres');
  assert.equal(loadConfig({DATABASE_URL: 'mysql://localhost/pharma'}).adapter, 'mysql');
  assert.equal(loadConfig({DB_ADAPTER: 'postgres', DATABASE_URL: 'postgres://localhost/pharma'}).adapter, 'postgres');
  assert.equal(loadConfig({DB_ADAPTER: 'mysql', DATABASE_URL: 'mysql://localhost/pharma'}).adapter, 'mysql');
  assert.equal(loadConfig({DB_ADAPTER: 'json', DATABASE_URL: 'mysql://localhost/pharma'}).adapter, 'json');
  assert.throws(() => loadConfig({DB_ADAPTER: 'postgres'}), /DATABASE_URL/);
  assert.throws(() => loadConfig({DB_ADAPTER: 'mysql'}), /DATABASE_URL/);
});
