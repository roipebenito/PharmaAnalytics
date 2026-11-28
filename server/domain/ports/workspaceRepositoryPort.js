'use strict';

/* ============================================================
   OUTBOUND PORT — the database contract
   ------------------------------------------------------------
   The application layer only knows this interface. Any adapter
   that implements these methods can be plugged in: JSON file,
   PostgreSQL, MySQL, an in-memory test double, etc.

   Every method is async and returns plain data. Adapters must
   translate their own errors into a rejected promise.
   ============================================================ */

/**
 * @typedef {Object} WorkspaceRecord
 * @property {Object|null} state
 * @property {Object|null} session
 * @property {string|null} stateUpdatedAt   ISO timestamp
 * @property {string|null} sessionUpdatedAt ISO timestamp
 */

/**
 * @typedef {Object} WorkspaceRepositoryPort
 * @property {() => Promise<void>} init              Prepare storage (create file/table).
 * @property {(name: string) => Promise<{state: Object|null, updatedAt: string|null}>} getState
 * @property {(name: string, state: Object) => Promise<{updatedAt: string, bytes: number}>} setState
 * @property {(name: string) => Promise<{session: Object|null, updatedAt: string|null}>} getSession
 * @property {(name: string, session: Object) => Promise<{updatedAt: string}>} setSession
 * @property {(name: string) => Promise<{cleared: boolean}>} clearSession
 * @property {(name: string) => Promise<{reset: boolean}>} resetWorkspace
 * @property {() => Promise<Object[]>} listWorkspaces
 * @property {(name: string) => Promise<Object>} meta
 * @property {() => Promise<void>} [close]           Release connections, if any.
 */

/* No runtime code: the port is a type/contract. */
module.exports = {};
