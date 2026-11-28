'use strict';

/* ============================================================
   OUTBOUND ADAPTER (A) — JSON file repository
   ------------------------------------------------------------
   Implements the workspace repository port with one local JSON
   file. Writes are atomic (temp file + rename) and serialised so
   parallel PUTs cannot lose an update.
   ============================================================ */

const fs = require('node:fs/promises');
const path = require('node:path');
const {
  WORKSPACES, emptyDb, normalise, clone, metaFor, summaryFor, bytes
} = require('../../domain/workspace');
const {DomainError} = require('../../domain/errors');

const DATA_FILE = process.env.PHARMA_DATA_FILE
  ? path.resolve(process.env.PHARMA_DATA_FILE)
  : path.join(__dirname, '..', '..', 'data', 'pharma.json');

let cache = null;
let writeQueue = Promise.resolve();
const now = () => new Date().toISOString();
const check = name => {
  if (!WORKSPACES.includes(name)) throw new DomainError(`Unknown workspace "${name}".`, 404);
};

async function readDb() {
  if (cache) return cache;
  try {
    cache = normalise(JSON.parse(await fs.readFile(DATA_FILE, 'utf8')));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn('[json-repo] could not read', DATA_FILE, '- starting empty:', err.message);
    }
    cache = emptyDb();
  }
  return cache;
}

async function writeDb(db) {
  await fs.mkdir(path.dirname(DATA_FILE), {recursive: true});
  const temp = `${DATA_FILE}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(db, null, 2), 'utf8');
  await fs.rename(temp, DATA_FILE);
  cache = db;
}

function mutate(fn) {
  const result = writeQueue.then(async () => {
    const db = await readDb();
    const value = fn(db);
    await writeDb(db);
    return value;
  });
  writeQueue = result.catch(() => {});
  return result;
}

async function init() {
  const db = await readDb();
  await fs.mkdir(path.dirname(DATA_FILE), {recursive: true});
  try {
    await fs.access(DATA_FILE);
  } catch {
    await writeDb(db);
  }
}

async function getState(name) {
  check(name);
  const w = (await readDb()).workspaces[name];
  return {state: w.state, updatedAt: w.stateUpdatedAt};
}

async function setState(name, state) {
  check(name);
  return mutate(db => {
    const w = db.workspaces[name];
    w.state = clone(state);
    w.stateUpdatedAt = now();
    return {updatedAt: w.stateUpdatedAt, bytes: bytes(w.state)};
  });
}

async function getSession(name) {
  check(name);
  const w = (await readDb()).workspaces[name];
  return {session: w.session, updatedAt: w.sessionUpdatedAt};
}

async function setSession(name, session) {
  check(name);
  return mutate(db => {
    const w = db.workspaces[name];
    w.session = clone(session);
    w.sessionUpdatedAt = now();
    return {updatedAt: w.sessionUpdatedAt};
  });
}

async function clearSession(name) {
  check(name);
  return mutate(db => {
    const w = db.workspaces[name];
    w.session = null;
    w.sessionUpdatedAt = null;
    return {cleared: true};
  });
}

async function resetWorkspace(name) {
  check(name);
  return mutate(db => {
    db.workspaces[name] = {state: null, session: null, stateUpdatedAt: null, sessionUpdatedAt: null};
    return {reset: true};
  });
}

async function listWorkspaces() {
  const db = await readDb();
  return WORKSPACES.map(name => summaryFor(name, db.workspaces[name]));
}

async function meta(name) {
  check(name);
  return metaFor(name, (await readDb()).workspaces[name]);
}

/* Also used by the factory when migrating existing JSON data into Postgres. */
async function snapshotAll() {
  const db = await readDb();
  return WORKSPACES.map(name => ({name, ...clone(db.workspaces[name])}));
}

module.exports = {
  DATA_FILE,
  init, getState, setState, getSession, setSession, clearSession,
  resetWorkspace, listWorkspaces, meta, snapshotAll,
  close: async () => {}
};
