import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

export function buildPgConfig() {
  if (process.env.DATABASE_URL) {
    return {
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.POSTGRES_SSL === 'true' ? { rejectUnauthorized: false } : false,
    };
  }
  return {
    host: process.env.POSTGRES_HOST || 'localhost',
    port: Number(process.env.POSTGRES_PORT || 5432),
    database: process.env.POSTGRES_DB || 'chartroom_erp',
    user: process.env.POSTGRES_USER || 'chartroom',
    password: process.env.POSTGRES_PASSWORD || '',
    ssl: process.env.POSTGRES_SSL === 'true' ? { rejectUnauthorized: false } : false,
  };
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
  latestMigration: string | null;
  totalMigrations: number;
}

export function isTransientPgStartupError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; errors?: unknown[] };
  const code = errObj.code ?? '';
  if (['57P03', '08001', '08006', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code)) {
    return true;
  }
  if (Array.isArray(errObj.errors)) {
    return errObj.errors.some((nested) => isTransientPgStartupError(nested));
  }
  const msg = (errObj.message ?? '').toLowerCase();
  return msg.includes('starting up') || msg.includes('econnrefused') || msg.includes('connection terminated');
}

export async function runPostgresMigrations(
  pool: Pick<Pool, 'query' | 'connect'>,
  migrationsDir = path.resolve(process.cwd(), 'db/migrations'),
): Promise<MigrationResult> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const fullPath = path.join(migrationsDir, file);
    const sql = await fs.readFile(fullPath, 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');

    const existing = await pool.query<{ checksum: string }>(
      'SELECT checksum FROM schema_migrations WHERE version = $1',
      [file],
    );

    if (existing.rows.length > 0) {
      if (existing.rows[0].checksum !== checksum) {
        throw new Error(`Migration checksum mismatch for ${file}. Never edit applied migrations; create a new migration file instead.`);
      }
      skipped.push(file);
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
        [file, checksum],
      );
      await client.query('COMMIT');
      applied.push(file);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    applied,
    skipped,
    latestMigration: files.length > 0 ? files[files.length - 1] : null,
    totalMigrations: files.length,
  };
}

export async function runPostgresMigrationsWithRetry(
  pool: Pick<Pool, 'query' | 'connect'>,
  migrationsDir = path.resolve(process.cwd(), 'db/migrations'),
  options: { maxAttempts?: number; retryDelayMs?: number } = {},
): Promise<MigrationResult> {
  const maxAttempts = options.maxAttempts ?? 10;
  const retryDelayMs = options.retryDelayMs ?? 1500;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await runPostgresMigrations(pool, migrationsDir);
    } catch (error) {
      lastError = error;
      if (!isTransientPgStartupError(error) || attempt === maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
  throw lastError;
}

const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectExecution) {
  const pool = new Pool(buildPgConfig());
  runPostgresMigrationsWithRetry(pool)
    .then((result) => {
      console.log('Migrations complete:', result);
      return pool.end();
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
