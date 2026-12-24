import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const TEST_DB_PATH = path.resolve(__dirname, '../../prisma/test.db');
const TEST_DB_URL = `file:${TEST_DB_PATH.replace(/\\/g, '/')}`;
const TEST_UPLOADS_DIR = path.resolve(__dirname, 'temp_uploads');

function assertSafeTestDatabase(dbUrl: string) {
  const normalized = dbUrl.toLowerCase();
  if (normalized.includes('dev.db') || !normalized.endsWith('/test.db')) {
    throw new Error(
      `[SAFETY ABORT] Refusing to run tests against non-test database URL: "${dbUrl}". Expected path ending in /test.db.`
    );
  }
}

export async function setup() {
  assertSafeTestDatabase(TEST_DB_URL);

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = TEST_DB_URL;
  process.env.STORAGE_UPLOADS_DIR = TEST_UPLOADS_DIR;

  // Recreate fresh isolated test uploads directory
  if (fs.existsSync(TEST_UPLOADS_DIR)) {
    fs.rmSync(TEST_UPLOADS_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(TEST_UPLOADS_DIR, { recursive: true });

  // Remove previous test.db so every run starts from a clean schema (never touches dev.db)
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
  const journalPath = `${TEST_DB_PATH}-journal`;
  if (fs.existsSync(journalPath)) {
    fs.unlinkSync(journalPath);
  }

  const serverRoot = path.resolve(__dirname, '../..');
  execSync('npx prisma db push --skip-generate --accept-data-loss', {
    cwd: serverRoot,
    env: {
      ...process.env,
      DATABASE_URL: TEST_DB_URL
    },
    stdio: 'pipe'
  });
}

export async function teardown() {
  if (fs.existsSync(TEST_UPLOADS_DIR)) {
    fs.rmSync(TEST_UPLOADS_DIR, { recursive: true, force: true });
  }
}
