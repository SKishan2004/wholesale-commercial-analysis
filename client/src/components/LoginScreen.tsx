import React, { useState } from 'react';
import { Lock, AlertTriangle, LogIn, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ActionButton, StatusPill, SurfaceCard } from '../design-system/ui';

export const LoginScreen: React.FC = () => {
  const { bootstrapRequired, login, bootstrap } = useAuth();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (bootstrapRequired && password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      if (bootstrapRequired) {
        await bootstrap(email, displayName, password);
      } else {
        await login(email, password);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#071a38] flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="bg-white border border-[#0044b8] border-t-4 border-t-[#0066ff] p-7 space-y-5">
          {/* Mobileum Brand Lockup */}
          <div className="flex items-center gap-3 pb-4 border-b border-[#d8e1ee]">
            <img src="/mobileum-logo.png" alt="Mobileum" className="w-10 h-10 object-contain shrink-0" />
            <div>
              <h1 className="text-base font-bold text-[#071a38] tracking-tight leading-tight">
                Mobileum
              </h1>
              <p className="text-[11px] font-medium text-[#0044b8] uppercase tracking-wider">
                Wholesale Commercial Analysis
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#071a38] flex items-center gap-1.5">
              {bootstrapRequired ? <UserPlus className="w-3.5 h-3.5 text-[#0044b8]" /> : <Lock className="w-3.5 h-3.5 text-[#0044b8]" />}
              {bootstrapRequired ? 'Initial Admin Setup' : 'Sign In'}
            </h2>
            <StatusPill label={bootstrapRequired ? 'Setup' : 'Secure'} tone={bootstrapRequired ? 'amber' : 'blue'} />
          </div>

          {errorMsg && (
            <div className="p-2.5 bg-[#fef3f2] border border-[#fecdca] text-xs font-semibold text-[#912018] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {bootstrapRequired && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  placeholder="Administrator Name"
                  className="w-full px-3 py-2 text-xs border border-[#9fb3ce] text-[#071a38] focus:outline-none focus:border-[#0044b8]"
                />
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Work Email
              </label>
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full px-3 py-2 text-xs border border-[#9fb3ce] text-[#071a38] focus:outline-none focus:border-[#0044b8]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Password {bootstrapRequired && <span className="font-normal text-slate-400">(10+ chars)</span>}
              </label>
              <input
                type="password"
                required
                minLength={bootstrapRequired ? 10 : 1}
                autoComplete={bootstrapRequired ? 'new-password' : 'current-password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••••"
                className="w-full px-3 py-2 text-xs border border-[#9fb3ce] text-[#071a38] focus:outline-none focus:border-[#0044b8]"
              />
            </div>

            {bootstrapRequired && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="w-full px-3 py-2 text-xs border border-[#9fb3ce] text-[#071a38] focus:outline-none focus:border-[#0044b8]"
                />
              </div>
            )}

            <ActionButton variant="primary" size="md" type="submit" disabled={busy} className="w-full py-2.5 mt-1">
              {bootstrapRequired ? <UserPlus className="w-3.5 h-3.5" /> : <LogIn className="w-3.5 h-3.5" />}
              {busy ? 'Signing in…' : bootstrapRequired ? 'Create Admin Account' : 'Sign In'}
            </ActionButton>
          </form>

          <p className="text-[10px] text-slate-400 text-center pt-2 border-t border-[#e6ecf4]">
            Mobileum Wholesale Intelligence Portal
          </p>
        </div>
        <SurfaceCard className="hidden">{null}</SurfaceCard>
      </div>
    </div>
  );
};

export default LoginScreen;
