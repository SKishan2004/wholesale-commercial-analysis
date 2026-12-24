/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function computeSha256(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
}

function findTargetDir() {
  const argIdx = process.argv.indexOf('--dir');
  if (argIdx >= 0 && process.argv[argIdx + 1]) {
    return path.resolve(process.argv[argIdx + 1]);
  }
  const root = path.resolve(__dirname, '../backups');
  if (!fs.existsSync(root)) throw new Error(`Backups directory does not exist: ${root}`);
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => path.join(root, d.name))
    .filter(p => fs.existsSync(path.join(p, 'manifest.json')))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (dirs.length === 0) throw new Error('No backups with manifest.json found.');
  return dirs[0];
}

try {
  const dir = findTargetDir();
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  const dbFilename = manifest.backupFile || 'dev.db';
  const dbPath = path.join(dir, dbFilename);

  if (!fs.existsSync(dbPath)) {
    throw new Error(`Backup DB file missing: ${dbPath}`);
  }
  const actualSha = computeSha256(dbPath);
  const actualSize = fs.statSync(dbPath).size;
  const expectedSha = String(manifest.sha256 || '').toUpperCase();
  const shaOk = !expectedSha || actualSha === expectedSha;
  const sizeOk = !manifest.sizeBytes || actualSize === manifest.sizeBytes;

  const result = {
    ok: shaOk && sizeOk,
    dir,
    expectedSha,
    actualSha,
    expectedSize: manifest.sizeBytes ?? null,
    actualSize,
    shaOk,
    sizeOk
  };

  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exit(1);
} catch (err) {
  console.error('❌ Backup verification failed:', err.message);
  process.exit(1);
}
