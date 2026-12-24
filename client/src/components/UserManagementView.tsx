import React, { useState, useEffect, useCallback } from 'react';
import { Shield, UserPlus, RefreshCw, Save, Globe, Check, X } from 'lucide-react';
import { UserRole } from '../context/AuthContext';
import { safeParseJson } from '../utils/apiUtils';
import { ActionButton, StatusPill, SurfaceCard } from '../design-system/ui';

interface AdminUserRow {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  authProvider: string;
  lastLoginAt: string | null;
  createdAt: string;
}

interface RoleMatrixEntry {
  role: UserRole;
  label: string;
  permissions: string[];
}

export const UserManagementView: React.FC = () => {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [roleMatrix, setRoleMatrix] = useState<RoleMatrixEntry[]>([]);
  const [policy, setPolicy] = useState<any | null>(null);
  const [sso, setSso] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create user modal
  const [showCreate, setShowCreate] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('ANALYST');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, pRes] = await Promise.all([
        fetch('/api/admin/users'),
        fetch('/api/admin/security-policy')
      ]);
      const ud = await safeParseJson(uRes, { users: [], roleMatrix: [] });
      const pd = await safeParseJson(pRes, { policy: null, sso: null });
      setUsers(ud.users || []);
      setRoleMatrix(ud.roleMatrix || []);
      setPolicy(pd.policy || null);
      setSso(pd.sso || null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: newEmail, displayName: newName, password: newPassword, role: newRole })
    });
    const data = await safeParseJson(res, null);
    if (!res.ok) {
      setNotice({ type: 'error', text: data?.error || 'Failed to create user.' });
      return;
    }
    setShowCreate(false);
    setNewEmail(''); setNewName(''); setNewPassword(''); setNewRole('ANALYST');
    setNotice({ type: 'success', text: `Created user ${data.user.email} (${data.user.role}).` });
    await loadAll();
  };

  const handleUpdateUser = async (userId: string, patch: Partial<{ role: UserRole; isActive: boolean }>) => {
    setNotice(null);
    const res = await fetch(`/api/admin/users/${userId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    const data = await safeParseJson(res, null);
    if (!res.ok) {
      setNotice({ type: 'error', text: data?.error || 'Failed to update user.' });
      return;
    }
    setNotice({ type: 'success', text: `Updated ${data.user.email}.` });
    await loadAll();
  };

  const handleSavePolicy = async () => {
    if (!policy) return;
    setNotice(null);
    const res = await fetch('/api/admin/security-policy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preventSelfApproval: policy.preventSelfApproval,
        requireCommentOnReject: policy.requireCommentOnReject,
        requireCommentOnChanges: policy.requireCommentOnChanges,
        sessionTtlMinutes: Number(policy.sessionTtlMinutes)
      })
    });
    const data = await safeParseJson(res, null);
    if (!res.ok) {
      setNotice({ type: 'error', text: data?.error || 'Failed to save security policy.' });
      return;
    }
    setPolicy(data.policy);
    setNotice({ type: 'success', text: 'Security policies updated and logged to Audit Trail.' });
  };

  return (
    <div className="space-y-5">
      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 shrink-0"><Shield className="w-5 h-5" /></div>
          <div>
            <h2 className="text-base font-bold text-[#0f2942]">User Management, RBAC & Security Policies</h2>
            <p className="text-xs text-slate-500 mt-0.5">Administrator controls for accounts, role permissions, separation of duties, session TTL, and SSO readiness.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ActionButton variant="secondary" onClick={loadAll}><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</ActionButton>
          <ActionButton variant="primary" onClick={() => setShowCreate(true)}><UserPlus className="w-3.5 h-3.5" /> Add User</ActionButton>
        </div>
      </SurfaceCard>

      {notice && (
        <div className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${notice.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-[11px] underline cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Users Table */}
      <SurfaceCard className="p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#0f2942]">Platform Users ({users.length})</h3>
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                <th className="py-2.5 px-3">User</th>
                <th className="py-2.5 px-3">Role</th>
                <th className="py-2.5 px-3">Provider</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Last Login</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map(u => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-[#0f2942]">{u.displayName}</div>
                    <div className="text-[10px] text-slate-500">{u.email}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <select
                      value={u.role}
                      onChange={e => handleUpdateUser(u.id, { role: e.target.value as UserRole })}
                      className="px-2 py-1 text-[11px] font-semibold border border-slate-200 rounded-md bg-white"
                    >
                      {(['ADMINISTRATOR', 'ANALYST', 'COMMERCIAL_MANAGER', 'APPROVER', 'VIEWER'] as UserRole[]).map(r => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 px-3"><StatusPill label={u.authProvider} tone="slate" /></td>
                  <td className="py-2.5 px-3">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                      <input type="checkbox" checked={u.isActive} onChange={e => handleUpdateUser(u.id, { isActive: e.target.checked })} className="rounded border-slate-300 text-blue-600" />
                      {u.isActive ? 'Active' : 'Disabled'}
                    </label>
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-500">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('en-US') : 'Never'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SurfaceCard>

      {/* Policy + SSO */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {policy && (
          <SurfaceCard className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#0f2942]">Approval & Session Security Policy</h3>
            <div className="space-y-3 text-xs">
              <label className="flex items-center gap-2 font-semibold text-[#0f2942] cursor-pointer">
                <input type="checkbox" checked={policy.preventSelfApproval} onChange={e => setPolicy({ ...policy, preventSelfApproval: e.target.checked })} className="rounded border-slate-300 text-blue-600" />
                Prevent self-approval (Separation of Duties)
              </label>
              <label className="flex items-center gap-2 font-semibold text-[#0f2942] cursor-pointer">
                <input type="checkbox" checked={policy.requireCommentOnReject} onChange={e => setPolicy({ ...policy, requireCommentOnReject: e.target.checked })} className="rounded border-slate-300 text-blue-600" />
                Require mandatory comment when rejecting
              </label>
              <label className="flex items-center gap-2 font-semibold text-[#0f2942] cursor-pointer">
                <input type="checkbox" checked={policy.requireCommentOnChanges} onChange={e => setPolicy({ ...policy, requireCommentOnChanges: e.target.checked })} className="rounded border-slate-300 text-blue-600" />
                Require mandatory comment when requesting changes
              </label>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Session Expiration (Minutes)</label>
                <input type="number" min={15} max={10080} value={policy.sessionTtlMinutes} onChange={e => setPolicy({ ...policy, sessionTtlMinutes: e.target.value })} className="w-36 px-3 py-1.5 border border-slate-200 rounded-lg font-bold tabular-nums" />
              </div>
              <ActionButton variant="primary" onClick={handleSavePolicy}><Save className="w-3.5 h-3.5" /> Save Policy</ActionButton>
            </div>
          </SurfaceCard>
        )}

        {sso && (
          <SurfaceCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0f2942] flex items-center gap-2"><Globe className="w-4 h-4 text-blue-700" /> Enterprise SSO Readiness</h3>
              <StatusPill label={sso.connected ? 'Connected' : 'Not Configured'} tone={sso.connected ? 'green' : 'slate'} />
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{sso.message}</p>
            <div className="space-y-1.5 text-[11px]">
              {Object.entries(sso.envChecklist || {}).map(([key, ok]) => (
                <div key={key} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200">
                  <code className="font-semibold text-[#0f2942]">{key}</code>
                  <span className={`inline-flex items-center gap-1 font-bold ${ok ? 'text-emerald-700' : 'text-slate-400'}`}>
                    {ok ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                    {ok ? 'Set' : 'Unset'}
                  </span>
                </div>
              ))}
            </div>
          </SurfaceCard>
        )}
      </div>

      {/* Role Matrix */}
      {roleMatrix.length > 0 && (
        <SurfaceCard className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#0f2942]">RBAC Permission Matrix</h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
                  <th className="py-2 px-3">Role</th>
                  <th className="py-2 px-3">Granted Permissions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roleMatrix.map(rm => (
                  <tr key={rm.role}>
                    <td className="py-2.5 px-3 font-bold text-[#0f2942] whitespace-nowrap">{rm.label}</td>
                    <td className="py-2.5 px-3 flex flex-wrap gap-1">
                      {rm.permissions.map(p => <StatusPill key={p} label={p} tone="navy" />)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <SurfaceCard className="w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-[#0f2942]">Create Platform User</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateUser} className="space-y-3 text-xs">
              <div><label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Full Name</label><input type="text" required minLength={2} value={newName} onChange={e => setNewName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></div>
              <div><label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Email</label><input type="email" required value={newEmail} onChange={e => setNewEmail(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></div>
              <div><label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Temporary Password (min 10 chars)</label><input type="password" required minLength={10} value={newPassword} onChange={e => setNewPassword(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Role</label>
                <select value={newRole} onChange={e => setNewRole(e.target.value as UserRole)} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-semibold">
                  {(['ADMINISTRATOR', 'ANALYST', 'COMMERCIAL_MANAGER', 'APPROVER', 'VIEWER'] as UserRole[]).map(r => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <ActionButton variant="secondary" type="button" onClick={() => setShowCreate(false)}>Cancel</ActionButton>
                <ActionButton variant="primary" type="submit">Create User</ActionButton>
              </div>
            </form>
          </SurfaceCard>
        </div>
      )}
    </div>
  );
};

export default UserManagementView;
