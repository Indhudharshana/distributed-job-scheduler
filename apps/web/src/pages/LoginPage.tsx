import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.js';
import { Button } from '../components/ui/index.js';
import { ShieldCheck, Zap, Activity, Database } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const { login, register } = useAuth();
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [email, setEmail] = useState('admin@acme.dev');
  const [password, setPassword] = useState('password123');
  const [fullName, setFullName] = useState('Lead Architect');
  const [orgName, setOrgName] = useState('Acme Corp');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      if (isRegisterMode) {
        await register({ email, password, fullName, organizationName: orgName });
      } else {
        await login(email, password);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070b14] flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 rounded-3xl bg-[#0f172a] border border-[#1e293b] overflow-hidden shadow-2xl">
        {/* Left Feature Showcase */}
        <div className="p-8 md:p-12 bg-gradient-to-br from-blue-950/40 via-[#0d1322] to-[#0b0f19] border-r border-[#1e293b] flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-cyan-500 flex items-center justify-center font-bold text-white shadow-lg shadow-blue-500/30">
                ⚡
              </div>
              <div>
                <h1 className="text-base font-bold text-white tracking-tight">Distributed Job Scheduler</h1>
                <p className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest">Distributed Job Scheduler</p>
              </div>
            </div>

            <div className="mt-8 space-y-4 text-xs text-gray-300">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-[#131b2e] border border-[#1e293b]">
                <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-semibold text-gray-100">Atomic Job Claiming</h4>
                  <p className="text-gray-400 text-[11px] mt-0.5">Row-level locking via SELECT FOR UPDATE SKIP LOCKED.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-xl bg-[#131b2e] border border-[#1e293b]">
                <Activity className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-semibold text-gray-100">Zero-Loss Dead Letter Queue</h4>
                  <p className="text-gray-400 text-[11px] mt-0.5">Automated backoff retries with full jitter and instant DLQ replay.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-xl bg-[#131b2e] border border-[#1e293b]">
                <Database className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-semibold text-gray-100">ACID Multi-Tenancy</h4>
                  <p className="text-gray-400 text-[11px] mt-0.5">Strict organization and project isolation with IDOR protection.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-[#1e293b] text-[11px] text-gray-500 font-mono">
            Production Cluster v1.0.0 • PostgreSQL Engine
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="p-8 md:p-12 flex flex-col justify-center">
          <h2 className="text-xl font-bold text-gray-100">
            {isRegisterMode ? 'Register New Tenant' : 'Operator Sign In'}
          </h2>
          <p className="text-xs text-gray-400 mt-1">
            {isRegisterMode
              ? 'Provision a fresh organization, project, and queue.'
              : 'Sign in to access your queues, workers, and metrics.'}
          </p>

          {error && (
            <div className="mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {isRegisterMode && (
              <>
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
                    placeholder="e.g. Alex Mercer"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Organization Name</label>
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
                    placeholder="e.g. Acme Corp"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Work Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
                placeholder="name@company.com"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
                placeholder="••••••••••••"
              />
            </div>

            <div className="pt-2">
              <Button type="submit" isLoading={isLoading} className="w-full">
                {isRegisterMode ? 'Provision & Launch' : 'Enter Dashboard'}
              </Button>
            </div>
          </form>

          <div className="mt-6 text-center">
            <button
              onClick={() => setIsRegisterMode(!isRegisterMode)}
              className="text-xs text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
            >
              {isRegisterMode ? 'Already have an account? Sign in' : "Need an organization? Create one"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
