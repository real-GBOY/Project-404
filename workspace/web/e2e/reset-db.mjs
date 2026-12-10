// Recreate the throw-away e2e database, empty, right before the e2e API starts (it migrates on boot).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const env = fs.readFileSync(path.join(here, '../../backend/.env'), 'utf8');
const owner = env.match(/^AURIC_DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, '');
const c = new pg.Client({ connectionString: owner.replace(/\/[^/?]+(\?|$)/, '/postgres$1') });
await c.connect();
await c.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'auric_workspace_e2e' AND pid <> pg_backend_pid()");
await c.query('DROP DATABASE IF EXISTS auric_workspace_e2e');
await c.query('CREATE DATABASE auric_workspace_e2e');
await c.end();
console.log('e2e database recreated');
