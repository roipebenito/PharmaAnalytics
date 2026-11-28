'use strict';

/* ============================================================
   OUTBOUND ADAPTER (C) — MySQL repository
   ------------------------------------------------------------
   The third implementation of the same port. Only this file
   knows SQL and the `mysql2` driver; the domain, application and
   HTTP layers are completely unaware that MySQL exists.

   Table (created automatically by init()):

     workspaces (
       name VARCHAR(32) PRIMARY KEY,             -- 'mine' or 'demo'
       state JSON,
       session JSON,
       state_updated_at VARCHAR(40),
       session_updated_at VARCHAR(40)
     )

   Timestamps are stored as ISO strings so MySQL timezone settings
   cannot change the values the API returns.
   ============================================================ */

const mysql = require('mysql2/promise');
const {WORKSPACES, metaFor, summaryFor, bytes} = require('../../domain/workspace');
const {DomainError} = require('../../domain/errors');

const now = () => new Date().toISOString();
const parseJson = value => {
  if (value == null) return null;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return null; }
};

function createMysqlRepository(connectionString) {
  if (!connectionString) throw new Error('DATABASE_URL is required for the MySQL adapter.');

  let url;
  try { url = new URL(connectionString); }
  catch { throw new Error('Invalid DATABASE_URL for MySQL. Use mysql://user:password@host:3306/database'); }
  if (!/^mysql2?:$/i.test(url.protocol)) {
    throw new Error('MySQL adapter needs a mysql:// DATABASE_URL.');
  }

  const pool = mysql.createPool({
    host: url.hostname || '127.0.0.1',
    port: Number(url.port) || 3306,
    user: decodeURIComponent(url.username || ''),
    password: decodeURIComponent(url.password || ''),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    waitForConnections: true,
    connectionLimit: 5
  });

  const check = name => {
    if (!WORKSPACES.includes(name)) throw new DomainError(`Unknown workspace "${name}".`, 404);
  };
  const record = row => row ? {
    state: parseJson(row.state),
    session: parseJson(row.session),
    stateUpdatedAt: row.state_updated_at || null,
    sessionUpdatedAt: row.session_updated_at || null
  } : {state: null, session: null, stateUpdatedAt: null, sessionUpdatedAt: null};
  const fields = 'name, state, session, state_updated_at, session_updated_at';

  async function init() {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS workspaces (
        name VARCHAR(32) PRIMARY KEY,
        state JSON,
        session JSON,
        state_updated_at VARCHAR(40),
        session_updated_at VARCHAR(40)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    for (const name of WORKSPACES) {
      await pool.execute('INSERT IGNORE INTO workspaces (name) VALUES (?)', [name]);
    }
  }

  async function getState(name) {
    check(name);
    const [rows] = await pool.execute(
      'SELECT state, state_updated_at FROM workspaces WHERE name = ?', [name]);
    const r = record(rows[0]);
    return {state: r.state, updatedAt: r.stateUpdatedAt};
  }

  async function setState(name, state) {
    check(name);
    const at = now();
    await pool.execute(
      'UPDATE workspaces SET state = ?, state_updated_at = ? WHERE name = ?',
      [JSON.stringify(state), at, name]);
    return {updatedAt: at, bytes: bytes(state)};
  }

  async function getSession(name) {
    check(name);
    const [rows] = await pool.execute(
      'SELECT session, session_updated_at FROM workspaces WHERE name = ?', [name]);
    const r = record(rows[0]);
    return {session: r.session, updatedAt: r.sessionUpdatedAt};
  }

  async function setSession(name, session) {
    check(name);
    const at = now();
    await pool.execute(
      'UPDATE workspaces SET session = ?, session_updated_at = ? WHERE name = ?',
      [JSON.stringify(session), at, name]);
    return {updatedAt: at};
  }

  async function clearSession(name) {
    check(name);
    await pool.execute(
      'UPDATE workspaces SET session = NULL, session_updated_at = NULL WHERE name = ?', [name]);
    return {cleared: true};
  }

  async function resetWorkspace(name) {
    check(name);
    await pool.execute(`
      UPDATE workspaces
      SET state = NULL, session = NULL, state_updated_at = NULL, session_updated_at = NULL
      WHERE name = ?`, [name]);
    return {reset: true};
  }

  async function listWorkspaces() {
    const [rows] = await pool.execute(`SELECT ${fields} FROM workspaces`);
    return WORKSPACES.map(name => summaryFor(name, record(rows.find(r => r.name === name))));
  }

  async function meta(name) {
    check(name);
    const [rows] = await pool.execute(`SELECT ${fields} FROM workspaces WHERE name = ?`, [name]);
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

module.exports = {createMysqlRepository};
