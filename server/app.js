'use strict';

/* ============================================================
   COMPOSITION ROOT — wires the hexagonal layers together
   ------------------------------------------------------------
   inbound HTTP adapter -> application service -> repository port
                                               -> chosen DB adapter
   Only this file knows which adapter was selected.
   ============================================================ */

const express = require('express');
const path = require('node:path');
const {loadConfig} = require('./infrastructure/config');
const {createRepository} = require('./infrastructure/repositoryFactory');
const {createWorkspaceService} = require('./application/workspaceService');
const {createApiRouter} = require('./adapters/inbound/httpApi');

const ROOT = path.resolve(__dirname, '..');

async function createApp(config = loadConfig()) {
  const repository = await createRepository(config);
  const service = createWorkspaceService(repository);

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(express.json({limit: '10mb'}));

  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    const at = Date.now();
    res.on('finish', () => {
      console.log(`[api] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - at}ms)`);
    });
    next();
  });

  app.use('/api', createApiRouter(service, config.adapter));

  /* The same Express process also hosts the existing front-end. */
  app.use(express.static(ROOT, {index: 'index.html', extensions: ['html']}));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(ROOT, 'index.html'));
  });

  app.use((err, req, res, next) => {
    const status = err.status === 413 || err.type === 'entity.too.large' ? 413
      : err.status === 400 || err.type === 'entity.parse.failed' ? 400
        : err.status || 500;
    if (status >= 500) console.error('[error]', err);
    res.status(status).json({
      ok: false,
      error: status === 500 ? 'Internal server error' : (err.message || 'Bad request')
    });
  });

  app.locals.repository = repository;
  return app;
}

module.exports = {createApp};
