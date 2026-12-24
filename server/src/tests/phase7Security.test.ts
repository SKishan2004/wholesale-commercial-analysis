import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'http';
import { prisma } from '../db/prismaClient';
import { app } from '../server';
import { hashPassword, verifyPassword, getSsoStatus } from '../services/authService';
import { hasPermission } from '../security/rbac';

let server: http.Server;
let baseUrl: string;

async function req(
  path: string,
  options: { method?: string; token?: string; cookie?: string; csrf?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.cookie) headers['Cookie'] = options.cookie;
  if (options.csrf) headers['X-CSRF-Token'] = options.csrf;

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, headers: res.headers, json, text };
}

describe('Phase 7 - Enterprise Security, RBAC, Approval Workflow & Audit Trail', () => {
  let adminToken = '';
  let analystToken = '';
  let managerToken = '';
  let approverToken = '';
  let viewerToken = '';

  let adminCookie = '';
  let adminCsrf = '';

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

  it('1. Uses salted scrypt password hashing, honest SSO status, and security headers', async () => {
    const h1 = hashPassword('StrongPass!2026');
    const h2 = hashPassword('StrongPass!2026');
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(h1).not.toBe(h2); // Unique random salt per hash
    expect(verifyPassword('StrongPass!2026', h1)).toBe(true);
    expect(verifyPassword('WrongPass!2026', h1)).toBe(false);

    const sso = getSsoStatus();
    expect(sso.connected).toBe(false);

    const health = await req('/api/health');
    expect(health.status).toBe(200);
    expect(health.headers.get('x-content-type-options')).toBe('nosniff');
    expect(health.headers.get('x-frame-options')).toBe('DENY');
    expect(health.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(health.headers.get('x-powered-by')).toBeNull();
  });

  it('2. Blocks unauthenticated API access and locks bootstrap after initial Administrator', async () => {
    // Unauthenticated API access must return 401
    const unauth = await req('/api/simulations');
    expect(unauth.status).toBe(401);

    const statusBefore = await req('/api/auth/status');
    expect(statusBefore.json.bootstrapRequired).toBe(true);

    // Bootstrap first Administrator
    const boot = await req('/api/auth/bootstrap', {
      method: 'POST',
      body: { email: 'admin@test.local', displayName: 'Test Admin', password: 'AdminPassword!1' }
    });
    expect(boot.status).toBe(201);
    expect(boot.json.user.role).toBe('ADMINISTRATOR');
    expect(boot.json.user.passwordHash).toBeUndefined();
    adminToken = boot.json.token;
    adminCsrf = boot.json.csrfToken;
    const setCookie = boot.headers.get('set-cookie') || '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    adminCookie = setCookie.split(';')[0];

    // Second bootstrap attempt MUST be blocked (403)
    const secondBoot = await req('/api/auth/bootstrap', {
      method: 'POST',
      body: { email: 'hack@test.local', displayName: 'Hacker', password: 'HackPassword!12' }
    });
    expect(secondBoot.status).toBe(403);
  });

  it('3. Enforces CSRF on cookie-authenticated mutations and invalidates sessions on logout/expiry', async () => {
    // Missing CSRF header on cookie POST must return 403
    const noCsrf = await req('/api/admin/security-policy', {
      method: 'PUT',
      cookie: adminCookie,
      body: { preventSelfApproval: true }
    });
    expect(noCsrf.status).toBe(403);

    // Valid CSRF succeeds
    const withCsrf = await req('/api/admin/security-policy', {
      method: 'PUT',
      cookie: adminCookie,
      csrf: adminCsrf,
      body: { preventSelfApproval: true, sessionTtlMinutes: 60 }
    });
    expect(withCsrf.status).toBe(200);

    // Create users for all 4 remaining roles
    const usersToCreate = [
      { email: 'analyst@test.local', displayName: 'Sara Analyst', password: 'Password!1234', role: 'ANALYST' },
      { email: 'manager@test.local', displayName: 'Omar Manager', password: 'Password!1234', role: 'COMMERCIAL_MANAGER' },
      { email: 'approver@test.local', displayName: 'Nadia Approver', password: 'Password!1234', role: 'APPROVER' },
      { email: 'viewer@test.local', displayName: 'Ali Viewer', password: 'Password!1234', role: 'VIEWER' }
    ];
    for (const u of usersToCreate) {
      const c = await req('/api/admin/users', { method: 'POST', token: adminToken, body: u });
      expect(c.status).toBe(201);
    }

    analystToken = (await req('/api/auth/login', { method: 'POST', body: { email: 'analyst@test.local', password: 'Password!1234' } })).json.token;
    managerToken = (await req('/api/auth/login', { method: 'POST', body: { email: 'manager@test.local', password: 'Password!1234' } })).json.token;
    approverToken = (await req('/api/auth/login', { method: 'POST', body: { email: 'approver@test.local', password: 'Password!1234' } })).json.token;
    viewerToken = (await req('/api/auth/login', { method: 'POST', body: { email: 'viewer@test.local', password: 'Password!1234' } })).json.token;

    // Login -> Logout revokes session immediately
    const tempLogin = await req('/api/auth/login', { method: 'POST', body: { email: 'viewer@test.local', password: 'Password!1234' } });
    const tempToken = tempLogin.json.token;
    expect((await req('/api/auth/me', { token: tempToken })).status).toBe(200);
    await req('/api/auth/logout', { method: 'POST', token: tempToken });
    expect((await req('/api/auth/me', { token: tempToken })).status).toBe(401);

    // Expired session returns 401
    const expLogin = await req('/api/auth/login', { method: 'POST', body: { email: 'viewer@test.local', password: 'Password!1234' } });
    await prisma.userSession.updateMany({
      where: { user: { email: 'viewer@test.local' } },
      data: { expiresAt: new Date(Date.now() - 10_000) }
    });
    expect((await req('/api/auth/me', { token: expLogin.json.token })).status).toBe(401);

    // Re-login fresh viewerToken
    viewerToken = (await req('/api/auth/login', { method: 'POST', body: { email: 'viewer@test.local', password: 'Password!1234' } })).json.token;
  });

  it('4. Enforces RBAC strictly on backend APIs across all 5 roles', async () => {
    expect(hasPermission('VIEWER', 'simulations:write')).toBe(false);
    expect(hasPermission('ANALYST', 'approvals:decide')).toBe(false);
    expect(hasPermission('COMMERCIAL_MANAGER', 'approvals:submit')).toBe(true);
    expect(hasPermission('APPROVER', 'approvals:decide')).toBe(true);
    expect(hasPermission('ADMINISTRATOR', 'users:manage')).toBe(true);

    // Viewer cannot create simulations, access users, or read audit log
    expect((await req('/api/simulations', { method: 'POST', token: viewerToken, body: { name: 'Bad', outgoingMinutes: 10, incomingMinutes: 10, outgoingRevenueRate: 1, carriers: [] } })).status).toBe(403);
    expect((await req('/api/admin/users', { token: viewerToken })).status).toBe(403);
    expect((await req('/api/audit/events', { token: viewerToken })).status).toBe(403);

    // Analyst cannot submit approval, decide approval, or manage integrations
    expect((await req('/api/approvals/requests', { method: 'POST', token: analystToken, body: {} })).status).toBe(403);
    expect((await req('/api/integrations/sources/mobily-traffic-api/sync', { method: 'POST', token: analystToken })).status).toBe(403);

    // Manager cannot approve or manage users
    expect((await req('/api/admin/users', { token: managerToken })).status).toBe(403);
    expect((await req('/api/approval/approve', { method: 'POST', token: managerToken, body: {} })).status).toBe(403);

    // Approver cannot delete simulations or manage security policies
    expect((await req('/api/admin/security-policy', { token: approverToken })).status).toBe(403);
    expect((await req('/api/simulations/fake-id', { method: 'DELETE', token: approverToken })).status).toBe(403);

    // Read-only endpoints accessible to Viewer
    expect((await req('/api/executive/overview?mode=saved_simulations', { token: viewerToken })).status).toBe(200);
    expect((await req('/api/approvals/requests', { token: viewerToken })).status).toBe(200);
  });

  it('5. Executes full Approval Lifecycle: Draft -> Submit -> Under Review -> Changes Requested -> New Version -> Approved + Separation of Duties + Audit Log', async () => {
    const approvedBefore = await prisma.approvedCommercialDecision.count();

    const basePayload = {
      scenarioName: 'UAE Q1 Commercial Proposal',
      destinationCountry: 'UAE',
      destinationOperator: 'e& (Etisalat)',
      outgoingMinutes: 150000,
      incomingMinutes: 200000,
      outgoingRevenueRate: 0.95,
      carriers: [
        { carrierName: 'e& (Etisalat)', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.65, outgoingCostRate: 0.45 }
      ],
      submitImmediately: false
    };

    // Manager creates DRAFT v1
    const draftRes = await req('/api/approvals/requests', { method: 'POST', token: managerToken, body: basePayload });
    expect(draftRes.status).toBe(201);
    expect(draftRes.json.request.status).toBe('DRAFT');
    const reqId = draftRes.json.request.id;
    const v1Hash = draftRes.json.request.snapshotHash;

    // Submit v1
    const subRes = await req(`/api/approvals/requests/${reqId}/submit`, { method: 'POST', token: managerToken, body: { comment: 'Ready for review' } });
    expect(subRes.status).toBe(200);
    expect(subRes.json.request.status).toBe('SUBMITTED');

    // Approver starts review
    const revRes = await req(`/api/approvals/requests/${reqId}/decision`, { method: 'POST', token: approverToken, body: { action: 'START_REVIEW' } });
    expect(revRes.status).toBe(200);
    expect(revRes.json.request.status).toBe('UNDER_REVIEW');

    // Reject & Request Changes require mandatory comment
    const noCommentRej = await req(`/api/approvals/requests/${reqId}/decision`, { method: 'POST', token: approverToken, body: { action: 'REJECT', comment: '  ' } });
    expect(noCommentRej.status).toBe(400);

    const reqChanges = await req(`/api/approvals/requests/${reqId}/decision`, {
      method: 'POST',
      token: approverToken,
      body: { action: 'REQUEST_CHANGES', comment: 'Reduce outgoing cost rate to 0.42 before final sign-off.' }
    });
    expect(reqChanges.status).toBe(200);
    expect(reqChanges.json.request.status).toBe('CHANGES_REQUESTED');

    // Manager clones new version v2 with updated assumption (v1 snapshot preserved untouched!)
    const v2Res = await req(`/api/approvals/requests/${reqId}/new-version`, {
      method: 'POST',
      token: managerToken,
      body: {
        carriers: [{ carrierName: 'e& (Etisalat)', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.65, outgoingCostRate: 0.42 }],
        submissionNotes: 'Updated cost rate to 0.42',
        submitImmediately: true
      }
    });
    expect(v2Res.status).toBe(201);
    expect(v2Res.json.request.version).toBe(2);
    expect(v2Res.json.request.status).toBe('SUBMITTED');
    const v2Id = v2Res.json.request.id;

    // Verify v1 snapshot hash remained unchanged
    const v1Check = await req(`/api/approvals/requests/${reqId}`, { token: approverToken });
    expect(v1Check.json.request.snapshotHash).toBe(v1Hash);

    // Separation of duties: Admin submits v3 and tries to approve OWN submission -> 403!
    const selfSub = await req('/api/approvals/requests', {
      method: 'POST',
      token: adminToken,
      body: { ...basePayload, scenarioName: 'Self-Approve Check', submitImmediately: true }
    });
    const selfDecide = await req(`/api/approvals/requests/${selfSub.json.request.id}/decision`, {
      method: 'POST',
      token: adminToken,
      body: { action: 'APPROVE' }
    });
    expect(selfDecide.status).toBe(403);

    // Approver formally approves v2 -> atomically logs ApprovedCommercialDecision!
    const appRes = await req(`/api/approvals/requests/${v2Id}/decision`, {
      method: 'POST',
      token: approverToken,
      body: { action: 'APPROVE', comment: 'Approved updated commercial terms.' }
    });
    expect(appRes.status).toBe(200);
    expect(appRes.json.request.status).toBe('APPROVED');
    expect(appRes.json.request.approvedDecisionId).toBeTruthy();

    expect(await prisma.approvedCommercialDecision.count()).toBe(approvedBefore + 1);

    // Audit log is populated and append-only (no DELETE endpoint)
    const audit = await req('/api/audit/events?limit=50', { token: adminToken });
    expect(audit.status).toBe(200);
    const actions = audit.json.events.map((e: any) => e.action);
    expect(actions).toContain('USER_BOOTSTRAP_ADMIN');
    expect(actions).toContain('AUTH_LOGIN_SUCCESS');
    expect(actions).toContain('USER_CREATED');
    expect(actions).toContain('ACCESS_DENIED');
    expect(actions).toContain('APPROVAL_SELF_APPROVAL_BLOCKED');
    expect(actions).toContain('APPROVAL_APPROVED');

    const delAudit = await req('/api/audit/events', { method: 'DELETE', token: adminToken });
    expect([404, 405]).toContain(delAudit.status);
  });
});
