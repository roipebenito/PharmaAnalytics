'use strict';

/* Quick connection diagnostic: npm.cmd run db:check */

const {loadConfig} = require('./config');
const {createDb} = require('./db');

(async () => {
  const db = createDb(loadConfig());
  await db.init();
  const rows = await db.listWorkspaces();
  console.log('Supabase connection OK.');
  console.log(`Workspaces visible: ${rows.length}`);
  for (const row of rows) {
    console.log(`  ${row.name} — state: ${row.hasState ? 'yes' : 'no'}, session: ${row.hasSession ? 'yes' : 'no'}`);
  }
})().catch(err => {
  console.error('Supabase check failed:', err.message);
  if (/permission denied/i.test(err.message)) {
    console.error('Run supabase/schema.sql again in the SQL Editor. It grants service_role SELECT/INSERT/UPDATE/DELETE.');
  }
  process.exitCode = 1;
});
