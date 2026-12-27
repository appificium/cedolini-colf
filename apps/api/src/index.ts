import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { createPool, migrate, seedNormative2026 } from './db.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL mancante');

const pool = createPool(databaseUrl);
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = process.env.MIGRATIONS_DIR ?? path.resolve(here, '../../../db/migrations');
const applied = await migrate(pool, migrationsDir);
if (applied.length) console.log('Migrazioni applicate:', applied.join(', '));
await seedNormative2026(pool);

const staticDir = process.env.WEB_DIST ?? path.resolve(here, '../../web/dist');
const app = buildApp(pool, { staticDir });
const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: '0.0.0.0' });
console.log(`Cedolini colf in ascolto sulla porta ${port}`);
