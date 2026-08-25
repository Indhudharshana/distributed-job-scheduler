import React from 'react';
import { Layers, ShieldCheck, Zap, RefreshCw, Cpu, Database } from 'lucide-react';

export const ArchitectureView: React.FC = () => {
  return (
    <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-6 shadow-xl">
      <div className="flex items-center space-x-3 pb-4 border-b border-[#1f2937]">
        <div className="p-2.5 rounded-lg bg-indigo-500/10 text-indigo-400">
          <Layers className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-white">System Architecture & Design Guarantees</h3>
          <p className="text-xs text-slate-400">Core architectural pillars of the Distributed Job Scheduler</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-6">
        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center space-x-2 text-indigo-400 font-semibold text-sm">
            <ShieldCheck className="w-4 h-4" />
            <span>Atomic Concurrency</span>
          </div>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            Eliminates race conditions and double-claiming across parallel worker fleets using PostgreSQL <code className="text-indigo-300">SELECT ... FOR UPDATE SKIP LOCKED</code>.
          </p>
        </div>

        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center space-x-2 text-emerald-400 font-semibold text-sm">
            <Zap className="w-4 h-4" />
            <span>Resilient State Machine</span>
          </div>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            Strict lifecycle state transitions (<code className="text-emerald-300">QUEUED</code> &rarr; <code className="text-emerald-300">CLAIMED</code> &rarr; <code className="text-emerald-300">RUNNING</code> &rarr; <code className="text-emerald-300">COMPLETED</code>) with optimistic concurrency locks.
          </p>
        </div>

        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center space-x-2 text-amber-400 font-semibold text-sm">
            <RefreshCw className="w-4 h-4" />
            <span>Backoff & DLQ Subsystem</span>
          </div>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            Configurable retry policies (Fixed, Linear, Exponential with Full Jitter) with automatic Dead Letter Queue routing upon attempt exhaustion.
          </p>
        </div>

        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center space-x-2 text-cyan-400 font-semibold text-sm">
            <Cpu className="w-4 h-4" />
            <span>Stale Worker Recovery</span>
          </div>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            Autonomous reaper daemon detects heartbeat loss (&gt;30s) and recovers orphaned running jobs back to queue without data loss.
          </p>
        </div>

        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center space-x-2 text-rose-400 font-semibold text-sm">
            <Database className="w-4 h-4" />
            <span>Relational SSoT</span>
          </div>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            Full transactional auditability with execution histories, per-job stdout/stderr logs, worker telemetry, and cron schedules in PostgreSQL.
          </p>
        </div>

        <div className="p-4 rounded-lg bg-[#0b1120] border border-[#1e293b]">
          <div className="flex items-center space-x-2 text-purple-400 font-semibold text-sm">
            <Layers className="w-4 h-4" />
            <span>Multi-Tenant Queues</span>
          </div>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            Hierarchical partitioning (Org &rarr; Project &rarr; Queues) with queue-level concurrency limits, pause/resume switches, and priority weighting.
          </p>
        </div>
      </div>
    </div>
  );
};
