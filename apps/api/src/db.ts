import pg from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { NORMATIVE_2026 } from '@cedolini/payroll';

export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString });
}

/** Applica le migrazioni SQL in ordine, una sola volta ciascuna. */
export async function migrate(pool: Queryable, migrationsDir: string): Promise<string[]> {
  // Una sola connessione per tutta la migrazione: con un Pool, BEGIN/COMMIT
  // su connessioni diverse lascerebbero transazioni aperte e lock appesi.
  const client = typeof (pool as any).connect === 'function' ? await (pool as any).connect() : null;
  const db: Queryable = client ?? pool;
  try {
  await db.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
  );
  const applied = new Set(
    (await db.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name),
  );
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  const done: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    await db.query('BEGIN');
    try {
      await db.query(sql);
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await db.query('COMMIT');
      done.push(file);
    } catch (err) {
      await db.query('ROLLBACK');
      throw err;
    }
  }
  return done;
  } finally {
    client?.release();
  }
}

/** Inserisce/aggiorna la normativa 2026 riverificata: l'upsert fa arrivare le correzioni anche sui DB già avviati. */
export async function seedNormative2026(db: Queryable): Promise<void> {
  await db.query(
    `INSERT INTO normative_years (year, source, payload) VALUES ($1, $2, $3)
     ON CONFLICT (year) DO UPDATE SET source = EXCLUDED.source, payload = EXCLUDED.payload`,
    [NORMATIVE_2026.year, NORMATIVE_2026.source, JSON.stringify(NORMATIVE_2026)],
  );
}
