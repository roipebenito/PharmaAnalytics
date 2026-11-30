'use strict';

/* The only HTTP layer: Express routes call db.js directly. */

const express = require('express');
const {isWorkspace, httpError} = require('./db');
const {salesReport, analytics, collection, collectionNames} = require('./reports');

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function createApi(db) {
  const router = express.Router();
  const started = Date.now();
  const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const reply = (res, data) => res.json({ok: true, ...data});
  const workspace = name => {
    if (!isWorkspace(name)) throw httpError(`Unknown workspace "${name}". Use "mine", "demo" or "mine:<device-id>".`, 404);
    return name;
  };
  const payload = (body, key) => {
    if (!isObject(body) || !isObject(body[key])) {
      throw httpError(`Body must be an object with a "${key}" object.`, 400);
    }
    return body[key];
  };

  router.get('/health', (req, res) => {
    reply(res, {
      name: 'PharmaAnalytics API',
      version: '3.0.0',
      adapter: 'supabase',
      database: 'supabase',
      uptimeSeconds: Math.round((Date.now() - started) / 1000),
      time: new Date().toISOString()
    });
  });

  router.get('/workspaces', asyncRoute(async (req, res) => {
    reply(res, {workspaces: await db.listWorkspaces()});
  }));

  router.get('/workspaces/:workspace/state', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    reply(res, {workspace: name, ...await db.getState(name)});
  }));

  router.put('/workspaces/:workspace/state', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    reply(res, {workspace: name, ...await db.setState(name, payload(req.body, 'state'))});
  }));

  router.get('/workspaces/:workspace/session', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    reply(res, {workspace: name, ...await db.getSession(name)});
  }));

  router.put('/workspaces/:workspace/session', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    reply(res, {workspace: name, ...await db.setSession(name, payload(req.body, 'session'))});
  }));

  router.delete('/workspaces/:workspace/session', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    reply(res, {workspace: name, ...await db.clearSession(name)});
  }));

  router.get('/workspaces/:workspace/meta', asyncRoute(async (req, res) => {
    reply(res, await db.meta(workspace(req.params.workspace)));
  }));

  router.get('/workspaces/:workspace/collections/:name', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    const {state} = await db.getState(name);
    const rows = collection(state, req.params.name);
    if (!rows) {
      throw httpError(`Unknown collection. Choose one of: ${collectionNames.join(', ')}.`, 404);
    }
    reply(res, {workspace: name, name: req.params.name, count: rows.length, rows});
  }));

  router.get('/workspaces/:workspace/reports/sales', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    const {state} = await db.getState(name);
    reply(res, {
      workspace: name,
      ...salesReport(state, String(req.query.period || 'month'), String(req.query.value || ''))
    });
  }));

  router.get('/workspaces/:workspace/reports/analytics', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    const {state} = await db.getState(name);
    reply(res, {
      workspace: name,
      ...analytics(state, {
        range: String(req.query.range || 'month'),
        from: String(req.query.from || ''),
        to: String(req.query.to || '')
      })
    });
  }));

  router.delete('/workspaces/:workspace', asyncRoute(async (req, res) => {
    const name = workspace(req.params.workspace);
    if (String(req.query.confirm || '') !== 'yes') {
      throw httpError('Add ?confirm=yes to reset a workspace.', 400);
    }
    reply(res, {workspace: name, ...await db.resetWorkspace(name)});
  }));

  router.use((req, res) => res.status(404).json({ok: false, error: `Unknown endpoint: ${req.method} ${req.path}`}));

  return router;
}

module.exports = {createApi};
