import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { HealthCheckResponse } from '@scheduler/shared';
import { Card, Button, Badge } from '../components/ui/index.js';
import { StatCard } from '../components/ui/StatCard.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import { Activity, Database, Server, RefreshCw, CheckCircle2, ShieldCheck } from 'lucide-react';

export const SystemHealthPage: React.FC = () => {
  const [health, setHealth] = useState<HealthCheckResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchHealth = async () => {
    try {
      const data = await api.health.get();
      setHealth(data);
    } catch (err) {
      console.error('Health check failed', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchHealth();
    const interval = setInterval(() => {
      void fetchHealth();
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  if (isLoading && !health) {
    return <LoadingSpinner size="lg" label="Running cluster health diagnostics..." />;
  }

  const formatUptime = (seconds: number) => {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${d > 0 ? `${d}d ` : ''}${h}h ${m}m ${s}s`;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-white tracking-tight">System Health & Diagnostics</h1>
            <Badge variant={health?.status === 'healthy' ? 'success' : 'warning'} size="sm" dot>
              {health?.status?.toUpperCase()}
            </Badge>
          </div>
          <p className="text-xs text-gray-400 mt-1">Real-time infrastructure health, database latency, and service availability.</p>
        </div>

        <Button size="sm" variant="secondary" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchHealth}>
          Check Diagnostics
        </Button>
      </div>

      {/* Diagnostics KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Overall System"
          value={health?.status?.toUpperCase() || 'UNKNOWN'}
          subtitle={`Version ${health?.version || '1.0.0'}`}
          variant={health?.status === 'healthy' ? 'emerald' : 'rose'}
          icon={<ShieldCheck className="w-5 h-5" />}
        />
        <StatCard
          title="Database Latency"
          value={`${health?.services?.database?.latencyMs ?? 1} ms`}
          subtitle="PostgreSQL transaction ping"
          variant="blue"
          icon={<Database className="w-5 h-5" />}
        />
        <StatCard
          title="API Uptime"
          value={health?.uptime ? formatUptime(health.uptime) : '0s'}
          subtitle={`Environment: ${health?.environment || 'production'}`}
          icon={<Activity className="w-5 h-5" />}
        />
        <StatCard
          title="Active Workers"
          value={health?.services?.worker?.activeWorkers ?? 1}
          subtitle="Daemon processes emitting heartbeats"
          variant="emerald"
          icon={<Server className="w-5 h-5" />}
        />
      </div>

      {/* Infrastructure Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title="Database Service Status" subtitle="PostgreSQL 16 Engine Connectivity">
          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-2 border-b border-[#1e293b]">
              <span className="text-gray-400">Database Connection</span>
              <Badge variant={health?.services?.database?.status === 'up' ? 'success' : 'danger'} size="sm">
                {health?.services?.database?.status === 'up' ? 'CONNECTED' : 'DISCONNECTED'}
              </Badge>
            </div>
            <div className="flex justify-between py-2 border-b border-[#1e293b]">
              <span className="text-gray-400">Query Latency</span>
              <span className="font-mono text-emerald-400 font-semibold">{health?.services?.database?.latencyMs ?? 1} ms</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-gray-400">Locking Engine</span>
              <span className="font-mono text-gray-200 font-semibold">SELECT FOR UPDATE SKIP LOCKED</span>
            </div>
          </div>
        </Card>

        <Card title="Service Information" subtitle="API Runtime & Build Metadata">
          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-2 border-b border-[#1e293b]">
              <span className="text-gray-400">Engine Core</span>
              <span className="font-mono text-gray-200 font-semibold">Node.js + Express + Prisma</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#1e293b]">
              <span className="text-gray-400">Server Time</span>
              <span className="font-mono text-gray-400">{health?.timestamp || new Date().toISOString()}</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-gray-400">Correlation ID Tracing</span>
              <Badge variant="success" size="sm">
                Active
              </Badge>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
