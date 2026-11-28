'use strict';

/* ============================================================
   COMPOSITION — choose and wire the outbound adapter
   ------------------------------------------------------------
   Default: JSON file (zero setup).
   DATABASE_URL scheme mysql:// -> MySQL, postgres:// (or anything else)
   -> PostgreSQL. DB_ADAPTER overrides both.
   Existing JSON workspaces are copied into the selected database on first run.
   ============================================================ */

const jsonFileRepository = require('../adapters/outbound/jsonFileRepository');
const {createPostgresRepository} = require('../adapters/outbound/postgresRepository');
const {createMysqlRepository} = require('../adapters/outbound/mysqlRepository');

const LABELS = {postgres: 'PostgreSQL', mysql: 'MySQL'};

async function createRepository(config) {
  if (config.adapter === 'json') {
    await jsonFileRepository.init();
    return jsonFileRepository;
  }

  await jsonFileRepository.init();
  const repository = config.adapter === 'mysql'
    ? createMysqlRepository(config.databaseUrl)
    : createPostgresRepository(config.databaseUrl, config.dbSchema);
  await repository.init();

  /* One-time lift of any data saved by the JSON build. */
  const label = LABELS[config.adapter];
  for (const saved of await jsonFileRepository.snapshotAll()) {
    if (saved.state && !(await repository.getState(saved.name)).state) {
      await repository.setState(saved.name, saved.state);
      console.log(`[migrate] copied state for "${saved.name}" into ${label}`);
    }
    if (saved.session && !(await repository.getSession(saved.name)).session) {
      await repository.setSession(saved.name, saved.session);
      console.log(`[migrate] copied session for "${saved.name}" into ${label}`);
    }
  }
  return repository;
}

module.exports = {createRepository};
