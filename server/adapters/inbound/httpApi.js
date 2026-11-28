'use strict';

/* ============================================================
   INBOUND ADAPTER — HTTP / REST (Express router)
   ------------------------------------------------------------
   A driving adapter: translates HTTP into calls on the
   application service and sends the result as JSON. It holds no
   business rules and never touches the database.
   ============================================================ */

const express = require('express');

function createApiRouter(service, adapterName = 'json') {
  const router = express.Router();
  const started = Date.now();
  const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const reply = (res, data) => res.json({ok: true, ...data});

  router.get('/health', (req, res) => {
    reply(res, {
      name: 'PharmaAnalytics API',
      version: '1.2.0',
      adapter: adapterName,
      uptimeSeconds: Math.round((Date.now() - started) / 1000),
      time: new Date().toISOString()
    });
  });

  router.get('/workspaces', asyncRoute(async (req, res) => {
    reply(res, {workspaces: await service.listWorkspaces()});
  }));

  router.get('/workspaces/:workspace/state', asyncRoute(async (req, res) => {
    reply(res, await service.getState(req.params.workspace));
  }));

  router.put('/workspaces/:workspace/state', asyncRoute(async (req, res) => {
    reply(res, await service.saveState(req.params.workspace, req.body));
  }));

  router.get('/workspaces/:workspace/session', asyncRoute(async (req, res) => {
    reply(res, await service.getSession(req.params.workspace));
  }));

  router.put('/workspaces/:workspace/session', asyncRoute(async (req, res) => {
    reply(res, await service.saveSession(req.params.workspace, req.body));
  }));

  router.delete('/workspaces/:workspace/session', asyncRoute(async (req, res) => {
    reply(res, await service.clearSession(req.params.workspace));
  }));

  router.get('/workspaces/:workspace/meta', asyncRoute(async (req, res) => {
    reply(res, await service.meta(req.params.workspace));
  }));

  router.get('/workspaces/:workspace/collections/:name', asyncRoute(async (req, res) => {
    reply(res, await service.getCollection(req.params.workspace, req.params.name));
  }));

  router.get('/workspaces/:workspace/reports/sales', asyncRoute(async (req, res) => {
    reply(res, await service.salesReport(req.params.workspace, req.query.period, req.query.value));
  }));

  router.get('/workspaces/:workspace/reports/analytics', asyncRoute(async (req, res) => {
    reply(res, await service.analytics(req.params.workspace, {
      range: req.query.range, from: req.query.from, to: req.query.to
    }));
  }));

  router.delete('/workspaces/:workspace', asyncRoute(async (req, res) => {
    reply(res, await service.resetWorkspace(req.params.workspace, req.query.confirm));
  }));

  router.use((req, res) => res.status(404).json({ok: false, error: `Unknown endpoint: ${req.method} ${req.path}`}));

  return router;
}

module.exports = {createApiRouter};
