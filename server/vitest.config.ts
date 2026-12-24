import { defineConfig } from 'vitest/config';
import path from 'path';

const testDbPath = path.resolve(__dirname, 'prisma/test.db').replace(/\\/g, '/');
const testUploadsDir = path.resolve(__dirname, 'src/tests/temp_uploads');

export default defineConfig({
  test: {
    fileParallelism: false,
    globalSetup: ['./src/tests/globalSetup.ts'],
    setupFiles: ['./src/tests/testEnvSetup.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: `file:${testDbPath}`,
      STORAGE_UPLOADS_DIR: testUploadsDir,
      REPORTING_CURRENCY: 'SAR'
    }
  }
});
