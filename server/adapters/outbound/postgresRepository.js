'use strict';

/* ============================================================
   OUTBOUND ADAPTER (B) — PostgreSQL repository
   ------------------------------------------------------------
   The second implementation of the same port. Only this file
   knows SQL and the `pg` driver; the application layer above is
   completely unaware that Postgres exists.

   Table (created automatically by init()):

     workspaces (
       name TEXT PRIMARY KEY,
       state JSONB,
       session JSONB,
       state_updated_at TIMESTAMPTZ,
       session_updated_at TIMESTAMPTZ
     )
   ============================================================ */

const {Pool} = require('pg');
const {WORKSPACES, metaFor, summaryFor, bytes} = require('../../domain/workspace');
const {DomainError} = require('../../domain/errors');

const now = () => new Date().toISOString();
const iso = value => value ? new Date(value).toISOString() : null;

function createPostgresRepository(connectionString, schema = 'public') {
  if (!connectionString) throw new Error('DATABASE_URL is required for the PostgreSQL adapter.');
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) throw new Error('Invalid DB_SCHEMA name.');

  const pool = new Pool({connectionString, max: 5});
  const table = `${schema}.workspaces`;
  const check = name => {
    if (!WORKSPACES.includes(name)) throw new DomainError(`Unknown workspace "${name}".`, 404);
  };
  const record = row => row ? {
    state: row.state || null,
    session: row.session || null,
    stateUpdatedAt: iso(row.state_updated_at),
    sessionUpdatedAt: iso(row.session_updated_at)
  } : {state: null, session: null, stateUpdatedAt: null, sessionUpdatedAt: null};

  async function init() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ${table} (
        name TEXT PRIMARY KEY,
        state JSONB,
        session JSONB,
        state_updated_at TIMESTAMPTZ,
        session_updated_at TIMESTAMPTZ
      )`);
    for (const name of WORKSPACES) {
      await pool.query(`INSERT INTO ${table} (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, [name]);
    }
  }

  async function getState(name) {
    check(name);
    const {rows} = await pool.query(
      `SELECT state, state_updated_at FROM ${table} WHERE name = $1`, [name]);
    const r = record(rows[0]);
    return {state: r.state, updatedAt: r.stateUpdatedAt};
  }

  async function setState(name, state) {
    check(name);
    const at = now();
    await pool.query(
      `UPDATE ${table} SET state = $2::jsonb, state_updated_at = $3 WHERE name = $1`,
      [name, JSON.stringify(state), at]);
    return {updatedAt: at, bytes: bytes(state)};
  }

  async function getSession(name) {
    check(name);
    const {rows} = await pool.query(
      `SELECT session, session_updated_at FROM ${table} WHERE name = $1`, [name]);
    const r = record(rows[0]);
    return {session: r.session, updatedAt: r.sessionUpdatedAt};
  }

  async function setSession(name, session) {
    check(name);
    const at = now();
    await pool.query(
      `UPDATE ${table} SET session = $2::jsonb, session_updated_at = $3 WHERE name = $1`,
      [name, JSON.stringify(session), at]);
    return {updatedAt: at};
  }

  async function clearSession(name) {
    check(name);
    await pool.query(
      `UPDATE ${table} SET session = NULL, session_updated_at = NULL WHERE name = $1`, [name]);
    return {cleared: true};
  }

  async function resetWorkspace(name) {
    check(name);
    await pool.query(`
      UPDATE ${table}
      SET state = NULL, session = NULL, state_updated_at = NULL, session_updated_at = NULL
      WHERE name = $1`, [name]);
    return {reset: true};
  }

  async function listWorkspaces() {
    const {rows} = await pool.query(
      `SELECT name, state, session, state_updated_at, session_updated_at FROM ${table}`);
    return WORKSPACES.map(name => {
      const row = rows.find(r => r.name === name);
      return summaryFor(name, record(row));
    });
  }

  async function meta(name) {
    check(name);
    const {rows} = await pool.query(
      `SELECT state, session, state_updated_at, session_updated_at FROM ${table} WHERE name = $1`, [name]);
    return metaFor(name, record(rows[0]));
  }

  return {
    init, getState, setState, getSession, setSession, clearSession,
    resetWorkspace, listWorkspaces, meta,
    close: async () => { await pool.end(); },
    /* exposed only to the composition root for migration */
    _pool: pool
  };
}

module.exports = {createPostgresRepository};
