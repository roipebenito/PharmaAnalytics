'use strict';

/* One-off migration: copy the old JSON workspaces into Supabase.
   Run with: npm.cmd run migrate
   The legacy "mine" row is stored under its original name. The browser will
   adopt it into the current device workspace on first boot if that device has
   no saved My data yet. */

const fs = require('node:fs');
const path = require('node:path');
const {loadConfig} = require('./config');
const {createDb, isWorkspace} = require('./db');

const SOURCE = path.resolve(__dirname, 'data', 'pharma.json');

(async () => {
  const db = createDb(loadConfig());
  await db.init();

  const raw = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
  const workspaces = raw && raw.workspaces;
  if (!workspaces || typeof workspaces !== 'object') {
    throw new Error(`No workspaces object found in ${SOURCE}`);
  }

  for (const name of Object.keys(workspaces)) {
    if (!isWorkspace(name)) {
      console.log(`Skipped unknown workspace name: ${name}`);
      continue;
    }
    const row = workspaces[name] || {};
    if (row.state && typeof row.state === 'object') {
      const result = await db.setState(name, row.state);
      console.log(`Migrated state: ${name} (${result.bytes} bytes)`);
    }
    if (row.session && typeof row.session === 'object') {
      await db.setSession(name, row.session);
      console.log(`Migrated session: ${name}`);
    }
  }

  console.log('Migration complete.');
  console.log('Legacy "mine" is stored. Open the app once on each device to adopt it into My data.');
})().catch(err => {
  console.error('Migration failed:', err.message);
  if (/permission denied/i.test(err.message)) {
    console.error('Run the updated supabase/schema.sql in the SQL Editor to grant service_role access.');
  }
  process.exitCode = 1;
});
