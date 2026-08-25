import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { WorkerDTO } from '@scheduler/shared';
import { Card, Button, Badge } from '../components/ui/index.js';
import { StatCard } from '../components/ui/StatCard.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { Cpu, Activity, HardDrive, RefreshCw, AlertTriangle, ShieldCheck } from 'lucide-react';

export const WorkersPage: React.FC = () => {
  const [workers, setWorkers] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchWorkers = async () => {
    try {
      const data = await api.workers.list();
      setWorkers(data);
    } catch (err: any) {
      console.error('Failed to load workers', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchWorkers();
    const interval = setInterval(() => {
      void fetchWorkers();
    }, 4000); // 4s heartbeat refresh
    return () => clearInterval(interval);
  }, []);

  const activeCount = workers.filter((w) => w.status === 'ACTIVE').length;
  const staleCount = workers.filter((w) => w.status === 'STALE' || w.status === 'DEAD').length;
  const totalConcurrency = workers.reduce((acc, w) => acc + (w.concurrencyLimit || 0), 0);
  const activeJobsTotal = workers.reduce((acc, w) => acc + (w.activeJobsCount || 0), 0);

  if (isLoading && workers.length === 0) {
    return <LoadingSpinner size="lg" label="Scanning worker daemon fleet..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Worker Fleet Matrix</h1>
          <p className="text-xs text-gray-400 mt-1">Distributed node daemon health, heartbeats, and active execution slots.</p>
        </div>
        <Button size="sm" variant="secondary" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchWorkers}>
          Refresh Fleet
        </Button>
      </div>

      {/* Fleet KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Active Workers"
          value={activeCount}
          subtitle="Heartbeats verified < 30s"
          variant="emerald"
          icon={<Cpu className="w-5 h-5" />}
        />
        <StatCard
          title="Total Cluster Slots"
          value={totalConcurrency}
          subtitle="Max concurrent worker slots"
          variant="blue"
          icon={<Activity className="w-5 h-5" />}
        />
        <StatCard
          title="Active In-Flight"
          value={activeJobsTotal}
          subtitle="Currently processing jobs"
          variant="emerald"
          icon={<HardDrive className="w-5 h-5" />}
        />
        <StatCard
          title="Stale / Dead Nodes"
          value={staleCount}
          subtitle="Missed heartbeat window"
          variant={staleCount > 0 ? 'rose' : 'default'}
          icon={<AlertTriangle className="w-5 h-5" />}
        />
      </div>

      {/* Workers Table */}
      {workers.length === 0 ? (
        <EmptyState
          title="No Registered Worker Nodes"
          description="Start a worker process using 'npm run dev --workspace=@scheduler/worker' to register nodes."
          icon={<Cpu className="w-8 h-8" />}
        />
      ) : (
        <div className="rounded-2xl bg-[#0f172a] border border-[#1e293b] overflow-hidden shadow-lg">
          <table className="w-full text-left text-xs text-gray-300">
            <thead className="bg-[#0b0f19] border-b border-[#1e293b] text-gray-400 font-mono uppercase text-[10px]">
              <tr>
                <th className="px-6 py-3.5">Worker ID / Hostname</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5">Process PID</th>
                <th className="px-6 py-3.5">Active / Max Slots</th>
                <th className="px-6 py-3.5">Memory Usage</th>
                <th className="px-6 py-3.5">Last Heartbeat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e293b]/60">
              {workers.map((w) => {
                const isOnline = w.status === 'ACTIVE';
                const memMb = w.lastHeartbeat?.memoryUsageBytes
                  ? Math.round(w.lastHeartbeat.memoryUsageBytes / 1024 / 1024)
                  : null;

                return (
                  <tr key={w.id} className="hover:bg-[#131b2e]/60">
                    <td className="px-6 py-4">
                      <div className="font-mono font-semibold text-gray-100">{w.id}</div>
                      <div className="text-[11px] text-gray-400 font-mono mt-0.5">Host: {w.hostname}</div>
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant={isOnline ? 'success' : w.status === 'STALE' ? 'warning' : 'danger'} size="sm" dot>
                        {w.status}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 font-mono font-medium text-gray-300">{w.processId}</td>
                    <td className="px-6 py-4 font-mono">
                      <span className="font-bold text-blue-400">{w.activeJobsCount}</span> / {w.concurrencyLimit}
                    </td>
                    <td className="px-6 py-4 font-mono text-gray-400">{memMb ? `${memMb} MB` : '—'}</td>
                    <td className="px-6 py-4 font-mono text-gray-400">
                      {new Date(w.lastHeartbeatAt).toLocaleTimeString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
