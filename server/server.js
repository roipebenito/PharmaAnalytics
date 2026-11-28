'use strict';

const {createApp} = require('./app');
const {loadConfig} = require('./infrastructure/config');

(async () => {
  const config = loadConfig();
  const app = await createApp(config);

  const server = app.listen(config.port, config.host, () => {
    console.log('PharmaAnalytics is running');
    console.log(`  App:     http://localhost:${config.port}/`);
    console.log(`  API:     http://localhost:${config.port}/api/health`);
    const labels = {json: 'JSON file', postgres: 'PostgreSQL', mysql: 'MySQL'};
    console.log(`  Adapter: ${config.adapter} (${labels[config.adapter]})`);
    if (config.adapter === 'json') {
      console.log(`  Data:    ${require('./adapters/outbound/jsonFileRepository').DATA_FILE}`);
    }
  });

  const shutdown = () => {
    server.close(async () => {
      if (app.locals.repository && app.locals.repository.close) {
        await app.locals.repository.close();
      }
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
})().catch(err => {
  console.error('Could not start server:', err);
  process.exitCode = 1;
});
