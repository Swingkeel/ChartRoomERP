import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  isTransientPgStartupError,
  runPostgresMigrations,
  runPostgresMigrationsWithRetry,
} from './migrate';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'db/migrations');

test('db/migrations files are lexically ordered and strictly additive (no DROP TABLE or TRUNCATE)', async () => {
  const files = (await fs.readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  assert.ok(files.includes('0001_initial_schema.sql'));
  assert.ok(files.includes('0002_workspace_settings.sql'));
  assert.ok(files.includes('0003_bank_reconciliation.sql'));
  assert.ok(files.includes('0004_equity_liability_review.sql'));
  assert.equal(files[files.length - 1], '0004_equity_liability_review.sql');

  for (const file of files) {
    const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    assert.equal(/\bDROP\s+TABLE\b/i.test(sql), false, `${file} must not drop existing tables`);
    assert.equal(/\bTRUNCATE\b/i.test(sql), false, `${file} must not truncate existing business data`);
  }
});

test('runPostgresMigrations skips previously applied migrations and applies only new migrations atomically', async () => {
  const sql0001 = await fs.readFile(path.join(MIGRATIONS_DIR, '0001_initial_schema.sql'), 'utf8');
  const sql0002 = await fs.readFile(path.join(MIGRATIONS_DIR, '0002_workspace_settings.sql'), 'utf8');
  const appliedMap = new Map<string, string>([
    ['0001_initial_schema.sql', crypto.createHash('sha256').update(sql0001).digest('hex')],
    ['0002_workspace_settings.sql', crypto.createHash('sha256').update(sql0002).digest('hex')],
  ]);

  const txLog: string[] = [];
  const mockPool = {
    async query<T = unknown>(text: string, params?: unknown[]): Promise<{ rows: T[] }> {
      if (text.includes('SELECT checksum FROM schema_migrations')) {
        const version = String(params?.[0] ?? '');
        const checksum = appliedMap.get(version);
        return { rows: (checksum ? [{ checksum }] : []) as T[] };
      }
      return { rows: [] };
    },
    async connect() {
      return {
        async query(text: string, params?: unknown[]) {
          txLog.push(text.trim().split('\n')[0]);
          if (text.includes('INSERT INTO schema_migrations')) {
            appliedMap.set(String(params?.[0]), String(params?.[1]));
          }
          return { rows: [] };
        },
        release() {
          txLog.push('RELEASE');
        },
      };
    },
  };

  const result = await runPostgresMigrations(mockPool as never, MIGRATIONS_DIR);
  assert.deepEqual(result.skipped, ['0001_initial_schema.sql', '0002_workspace_settings.sql']);
  assert.deepEqual(result.applied, ['0003_bank_reconciliation.sql', '0004_equity_liability_review.sql']);
  assert.equal(result.latestMigration, '0004_equity_liability_review.sql');
  assert.equal(result.totalMigrations, 4);
  assert.equal(txLog[0], 'BEGIN');
  assert.ok(txLog.includes('COMMIT'));
  assert.equal(txLog[txLog.length - 1], 'RELEASE');
});

test('runPostgresMigrations rejects checksum tampering on historical migrations', async () => {
  const mockPool = {
    async query<T = unknown>(text: string): Promise<{ rows: T[] }> {
      if (text.includes('SELECT checksum FROM schema_migrations')) {
        return { rows: [{ checksum: 'tampered-checksum' }] as T[] };
      }
      return { rows: [] };
    },
    async connect() {
      throw new Error('Should not execute migration SQL on checksum mismatch');
    },
  };

  await assert.rejects(
    () => runPostgresMigrations(mockPool as never, MIGRATIONS_DIR),
    /Migration checksum mismatch/,
  );
});

test('runPostgresMigrationsWithRetry retries transient PostgreSQL startup errors before succeeding', async () => {
  let attempts = 0;
  const mockPool = {
    async query<T = unknown>(text: string): Promise<{ rows: T[] }> {
      if (text.includes('CREATE TABLE IF NOT EXISTS schema_migrations')) {
        attempts += 1;
        if (attempts < 3) {
          const err = new Error('the database system is starting up') as Error & { code?: string };
          err.code = '57P03';
          throw err;
        }
      }
      if (text.includes('SELECT checksum FROM schema_migrations')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
    async connect() {
      return {
        async query() {
          return { rows: [] };
        },
        release() {},
      };
    },
  };

  assert.equal(isTransientPgStartupError({ code: 'ECONNREFUSED' }), true);
  assert.equal(isTransientPgStartupError({ code: '42P01' }), false);

  const result = await runPostgresMigrationsWithRetry(mockPool as never, MIGRATIONS_DIR, {
    maxAttempts: 5,
    retryDelayMs: 5,
  });
  assert.equal(attempts, 3);
  assert.equal(result.applied.length, 4);
});
