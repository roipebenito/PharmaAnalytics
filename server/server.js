'use strict';

const {createApp} = require('./app');
const {loadConfig} = require('./config');

(async () => {
  const config = loadConfig();
  const app = await createApp(config);

  const server = app.listen(config.port, config.host, () => {
    console.log('PharmaAnalytics is running');
    console.log(`  App:      http://localhost:${config.port}/`);
    console.log(`  API:      http://localhost:${config.port}/api/health`);
    console.log(`  Supabase: ${config.url}`);
  });

  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
})().catch(err => {
  console.error('Could not start server:', err.message);
  if (/SUPABASE_/.test(err.message)) {
    console.error('Copy .env.example to .env, then add your Supabase URL and service role key.');
  }
  process.exitCode = 1;
});
