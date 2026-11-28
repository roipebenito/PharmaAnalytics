'use strict';

/* ============================================================
   CONFIGURATION — environment only
   ------------------------------------------------------------
   No component reads process.env directly except this file.
   ============================================================ */

function loadConfig(env = process.env) {
  const requested = String(env.DB_ADAPTER || '').toLowerCase();
  const connectionString = env.DATABASE_URL || '';
  const known = ['json', 'postgres', 'mysql'];

  /* DB_ADAPTER wins. Otherwise the URL scheme selects the database. */
  let adapter = known.includes(requested) ? requested : '';
  if (!adapter && /^mysql2?:\/\//i.test(connectionString)) adapter = 'mysql';
  if (!adapter && connectionString) adapter = 'postgres'; // historical default
  if (!adapter) adapter = 'json';

  if (adapter !== 'json' && !connectionString) {
    throw new Error(`DB_ADAPTER=${adapter} needs DATABASE_URL, e.g. mysql://user:password@localhost:3306/pharmaanalytics`);
  }

  return {
    adapter,
    databaseUrl: connectionString,
    dbSchema: String(env.DB_SCHEMA || 'public'),
    dataFile: env.PHARMA_DATA_FILE || '',
    port: Number(env.PORT) || 3000,
    host: env.HOST || '0.0.0.0'
  };
}

module.exports = {loadConfig};
