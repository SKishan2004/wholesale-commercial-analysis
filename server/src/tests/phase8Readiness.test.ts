import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { app } from '../server';

let server: http.Server;
let baseUrl: string;

async function req(
  urlPath: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const json: any = await res.json().catch(() => null);
  return { status: res.status, json };
}

describe('Phase 8 - Production Readiness, Probes & Backup Verification', () => {
  beforeAll(async () => {
    process.env.DISABLE_AUTO_LISTEN = 'true';
    await new Promise<void>(resolve => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('1. Exposes healthy Kubernetes/Docker liveness and readiness probes', async () => {
    const live = await req('/api/health/live');
    expect(live.status).toBe(200);
    expect(live.json.status).toBe('alive');

    const ready = await req('/api/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.json.status).toBe('ready');
    expect(ready.json.database.connected).toBe(true);
  });

  it('2. Restricts system-readiness diagnostics to Administrators and reports honest pending/warn checks', async () => {
    // Unauthenticated blocked
    expect((await req('/api/admin/system-readiness')).status).toBe(401);

    // Reuse existing test admin if phase7Security already ran on shared test.db; otherwise bootstrap fresh
    const statusRes = await req('/api/auth/status');
    let adminToken = '';
    if (statusRes.json?.bootstrapRequired) {
      const boot = await req('/api/auth/bootstrap', {
        method: 'POST',
        body: { email: 'admin-p8@test.local', displayName: 'P8 Admin', password: 'AdminPassword!P8' }
      });
      adminToken = boot.json.token;
    } else {
      const login = await req('/api/auth/login', {
        method: 'POST',
        body: { email: 'admin@test.local', password: 'AdminPassword!1' }
      });
      adminToken = login.json.token;
    }
    expect(adminToken).toBeTruthy();

    // Ensure viewer exists (idempotent login if already created)
    await req('/api/admin/users', {
      method: 'POST',
      token: adminToken,
      body: { email: 'viewer-p8@test.local', displayName: 'P8 Viewer', password: 'ViewerPassword!P8', role: 'VIEWER' }
    });
    const viewerToken = (
      await req('/api/auth/login', {
        method: 'POST',
        body: { email: 'viewer-p8@test.local', password: 'ViewerPassword!P8' }
      })
    ).json.token;
    expect(viewerToken).toBeTruthy();

    expect((await req('/api/admin/system-readiness', { token: viewerToken })).status).toBe(403);

    const report = await req('/api/admin/system-readiness', { token: adminToken });
    expect(report.status).toBe(200);
    expect(report.json.summary.totalChecks).toBeGreaterThanOrEqual(8);

    const ssoCheck = report.json.checks.find((c: any) => c.id === 'company_sso');
    expect(ssoCheck.status).toBe('PENDING');

    const dbCheck = report.json.checks.find((c: any) => c.id === 'database_engine');
    expect(dbCheck.status).toBe('WARN'); // SQLite in test/dev
  });

  it('3. Backup and SHA-256 verification scripts run cleanly against isolated test.db', () => {
    const testDb = path.resolve(__dirname, '../../prisma/test.db');
    const outRoot = path.resolve(__dirname, 'temp_uploads/p8_backups');
    const backupScript = path.resolve(__dirname, '../../scripts/backup-db.js');
    const verifyScript = path.resolve(__dirname, '../../scripts/verify-backup.js');

    const backupOut = execFileSync(process.execPath, [backupScript, '--db', testDb, '--out', outRoot, '--tag', 'test-snap'], {
      encoding: 'utf-8'
    });
    const backupJson = JSON.parse(backupOut);
    expect(backupJson.ok).toBe(true);
    expect(fs.existsSync(path.join(outRoot, 'test-snap', 'manifest.json'))).toBe(true);

    const verifyOut = execFileSync(process.execPath, [verifyScript, '--dir', path.join(outRoot, 'test-snap')], {
      encoding: 'utf-8'
    });
    const verifyJson = JSON.parse(verifyOut);
    expect(verifyJson.ok).toBe(true);
    expect(verifyJson.shaOk).toBe(true);
    expect(verifyJson.sizeOk).toBe(true);
  });
});
