'use strict';

/* Simple configuration for the Express + Supabase build.
   Credentials are read from environment variables (or a local .env file). */

const fs = require('node:fs');
const path = require('node:path');

function readEnvFile(env) {
  const file = path.resolve(__dirname, '..', '.env');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch { return env; }

  const merged = {...env};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (!match) continue;
    const key = match[1];
    if (merged[key] != null) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    merged[key] = value;
  }
  return merged;
}

function loadConfig(input = process.env) {
  const env = readEnvFile(input);
  const url = env.SUPABASE_URL || env.PHARMA_SUPABASE_URL || '';
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || '';

  if (!/^https:\/\/[^\s/]+\.supabase\.co\/?$/i.test(url.trim())) {
    throw new Error('Set SUPABASE_URL to https://YOUR-PROJECT.supabase.co in .env or the environment.');
  }
  if (!key) {
    throw new Error('Set SUPABASE_SERVICE_ROLE_KEY in .env or the environment. Do NOT put it in browser code.');
  }

  return {
    url: url.trim().replace(/\/$/, ''),
    key,
    port: Number(env.PORT) || 3000,
    host: env.HOST || '0.0.0.0'
  };
}

module.exports = {loadConfig};
