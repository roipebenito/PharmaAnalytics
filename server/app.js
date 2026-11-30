'use strict';

/* Express app: static front-end + JSON API backed directly by Supabase. */

const express = require('express');
const path = require('node:path');
const {loadConfig} = require('./config');
const {createDb} = require('./db');
const {createApi} = require('./api');

const ROOT = path.resolve(__dirname, '..');

async function createApp(config = loadConfig()) {
  const db = createDb(config);
  await db.init();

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

  app.use('/api', createApi(db));

  /* Only browser assets are public. Never let the static server expose the
     backend source, Supabase SQL, package files, .env or old JSON data. */
  const PRIVATE_PATH = /^\/(?:server|supabase|scripts|node_modules|\.git)(?:\/|$)|^\/(?:\.env[^/]*|package(?:-lock)?\.json|README\.md|API\.md|.*\.log)$/i;
  app.use((req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && PRIVATE_PATH.test(req.path)) {
      return res.status(404).end();
    }
    next();
  });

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

  app.locals.db = db;
  return app;
}

module.exports = {createApp};
