import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pool } from '../db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function runMigrations() {
  // Basit migration takibi: schema.sql + izlenen dosya. Üretimde daha güçlü bir sistem
  // (örn. node-pg-migrate) benimsenebilir; şimdilik tek şema dosyası idempotent.
  await pool.query('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())');
  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  await pool.query(
    `INSERT INTO _migrations(name) VALUES ('schema.sql')
     ON CONFLICT (name) DO NOTHING`
  );
  console.log('Migration uygulandı: schema.sql');
  await pool.end();
}

runMigrations().catch((err) => {
  console.error('Migration hatası:', err.message);
  process.exit(1);
});