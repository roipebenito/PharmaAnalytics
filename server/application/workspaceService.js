'use strict';

/* ============================================================
   APPLICATION — use cases
   ------------------------------------------------------------
   Talks to the repository PORT only. It never imports Express,
   pg, fs or any adapter. This is the layer that would stay the
   same if PostgreSQL were swapped for something else.
   ============================================================ */

const {isWorkspace, isObject, clone} = require('../domain/workspace');
const {DomainError} = require('../domain/errors');
const {salesReport, analytics, collection, collectionNames} = require('../domain/reporting');

function createWorkspaceService(repository) {
  const workspace = name => {
    if (!isWorkspace(name)) {
      throw new DomainError(`Unknown workspace "${name}". Use "mine" or "demo".`, 404);
    }
    return name;
  };
  const payload = (body, key, label) => {
    if (!isObject(body) || !isObject(body[key])) {
      throw new DomainError(`Body must be an object with a "${key}" object.`, 400);
    }
    return clone(body[key]);
  };

  return {
    listWorkspaces: () => repository.listWorkspaces(),

    getState: async name => {
      workspace(name);
      const result = await repository.getState(name);
      return {workspace: name, ...result};
    },
    saveState: async (name, body) => {
      workspace(name);
      const result = await repository.setState(name, payload(body, 'state', 'state'));
      return {workspace: name, ...result};
    },

    getSession: async name => {
      workspace(name);
      const result = await repository.getSession(name);
      return {workspace: name, ...result};
    },
    saveSession: async (name, body) => {
      workspace(name);
      const result = await repository.setSession(name, payload(body, 'session', 'session'));
      return {workspace: name, ...result};
    },
    clearSession: async name => {
      workspace(name);
      const result = await repository.clearSession(name);
      return {workspace: name, ...result};
    },

    resetWorkspace: async (name, confirmed) => {
      workspace(name);
      if (String(confirmed || '') !== 'yes') {
        throw new DomainError('Add ?confirm=yes to reset a workspace.', 400);
      }
      const result = await repository.resetWorkspace(name);
      return {workspace: name, ...result};
    },

    meta: async name => {
      workspace(name);
      return repository.meta(name);
    },

    getCollection: async (name, collectionName) => {
      workspace(name);
      const result = await repository.getState(name);
      const rows = collection(result.state, collectionName);
      if (!rows) {
        throw new DomainError(`Unknown collection. Choose one of: ${collectionNames.join(', ')}.`, 404);
      }
      return {workspace: name, name: collectionName, count: rows.length, rows};
    },

    salesReport: async (name, period, value) => {
      workspace(name);
      const result = await repository.getState(name);
      return {
        workspace: name,
        ...salesReport(result.state, String(period || 'month'), String(value || ''))
      };
    },

    analytics: async (name, options = {}) => {
      workspace(name);
      const result = await repository.getState(name);
      return {
        workspace: name,
        ...analytics(result.state, {
          range: String(options.range || 'month'),
          from: String(options.from || ''),
          to: String(options.to || '')
        })
      };
    }
  };
}

module.exports = {createWorkspaceService};
