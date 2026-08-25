import React from 'react';
import { Activity, Database, Cpu, Server, CheckCircle2, AlertCircle } from 'lucide-react';
import { HealthCheckResponse } from '@scheduler/shared';

interface HealthCardProps {
  health: HealthCheckResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export const HealthCard: React.FC<HealthCardProps> = ({ health, loading, error, onRefresh }) => {
  const isHealthy = health?.status === 'healthy';

  return (
    <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-6 shadow-xl">
      <div className="flex items-center justify-between pb-4 border-b border-[#1f2937]">
        <div className="flex items-center space-x-3">
          <div className={`p-2.5 rounded-lg ${isHealthy ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
            <Activity className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white tracking-wide">System Health & Diagnostics</h3>
            <p className="text-xs text-slate-400">Real-time status of backend, database, and worker fleet</p>
          </div>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="px-3.5 py-1.5 text-xs font-semibold bg-[#1e293b] hover:bg-[#334155] text-slate-200 rounded-lg transition-all disabled:opacity-50"
        >
          {loading ? 'Checking...' : 'Check Health'}
        </button>
      </div>

      {error ? (
        <div className="mt-4 p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 flex items-start space-x-3">
          <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <div className="text-xs">
            <span className="font-bold">Diagnostics Error:</span> {error}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
        {/* Core API Status */}
        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-indigo-400" />
              API Service
            </span>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
              health ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-700 text-slate-300'
            }`}>
              {health ? 'OPERATIONAL' : 'OFFLINE'}
            </span>
          </div>
          <div className="mt-3 text-xl font-bold text-white">
            {health ? `v${health.version}` : '--'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Uptime: {health ? `${health.uptime}s` : '--'}
          </div>
        </div>

        {/* PostgreSQL Database Status */}
        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-cyan-400" />
              PostgreSQL
            </span>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
              health?.services.database.status === 'up'
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-red-500/20 text-red-400'
            }`}>
              {health?.services.database.status === 'up' ? 'CONNECTED' : 'DISCONNECTED'}
            </span>
          </div>
          <div className="mt-3 text-xl font-bold text-white">
            {health?.services.database.latencyMs !== undefined ? `${health.services.database.latencyMs}ms` : '--'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Row Locking: FOR UPDATE SKIP LOCKED
          </div>
        </div>

        {/* Distributed Worker Status */}
        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-amber-400" />
              Worker Fleet
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-400">
              ACTIVE
            </span>
          </div>
          <div className="mt-3 text-xl font-bold text-white">
            {health?.services.worker?.activeWorkers ?? 1} Nodes Active
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Heartbeat Interval: 5,000ms
          </div>
        </div>
      </div>
    </div>
  );
};
