/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function computeSha256(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
}

function resolveDbPath() {
  const argIdx = process.argv.indexOf('--db');
  if (argIdx >= 0 && process.argv[argIdx + 1]) {
    return path.resolve(process.argv[argIdx + 1]);
  }
  const envUrl = process.env.DATABASE_URL || '';
  if (envUrl.startsWith('file:')) {
    const raw = envUrl.slice(5);
    return path.isAbsolute(raw) ? raw : path.resolve(__dirname, '../prisma', raw);
  }
  return path.resolve(__dirname, '../prisma/dev.db');
}

function resolveOutRoot() {
  const argIdx = process.argv.indexOf('--out');
  if (argIdx >= 0 && process.argv[argIdx + 1]) {
    return path.resolve(process.argv[argIdx + 1]);
  }
  return path.resolve(__dirname, '../backups');
}

async function runBackup() {
  const dbPath = resolveDbPath();
  if (!fs.existsSync(dbPath)) {
    throw new Error(`SQLite database file not found at: ${dbPath}`);
  }

  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const tagIdx = process.argv.indexOf('--tag');
  const tag = tagIdx >= 0 && process.argv[tagIdx + 1] ? process.argv[tagIdx + 1] : `backup-${ts}`;
  const outDir = path.join(resolveOutRoot(), tag);

  fs.mkdirSync(outDir, { recursive: true });
  const targetDb = path.join(outDir, path.basename(dbPath));
  fs.copyFileSync(dbPath, targetDb);

  const sha256 = computeSha256(targetDb);
  const sizeBytes = fs.statSync(targetDb).size;

  const manifest = {
    tag,
    createdAt: new Date().toISOString(),
    sourceFile: path.basename(dbPath),
    backupFile: path.basename(targetDb),
    sha256,
    sizeBytes,
    provider: 'SQLite'
  };

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ ok: true, outDir, ...manifest }, null, 2));
}

runBackup().catch(err => {
  console.error('❌ Backup failed:', err.message);
  process.exit(1);
});
