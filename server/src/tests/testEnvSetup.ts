import path from 'path';

const TEST_DB_PATH = path.resolve(__dirname, '../../prisma/test.db');
const EXPECTED_TEST_URL = `file:${TEST_DB_PATH.replace(/\\/g, '/')}`;
const TEST_UPLOADS_DIR = path.resolve(__dirname, 'temp_uploads');

const activeUrl = process.env.DATABASE_URL || EXPECTED_TEST_URL;
const normalized = activeUrl.toLowerCase();

if (normalized.includes('dev.db') || !normalized.endsWith('/test.db')) {
  throw new Error(
    `[SAFETY ABORT] Test environment attempted to connect to "${activeUrl}". Tests are strictly isolated to test.db.`
  );
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = activeUrl;
process.env.STORAGE_UPLOADS_DIR = process.env.STORAGE_UPLOADS_DIR || TEST_UPLOADS_DIR;
