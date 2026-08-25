import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { SystemMetricsDTO } from '@scheduler/shared';
import { StatCard } from '../components/ui/StatCard.js';
import { Card, Badge, Button } from '../components/ui/index.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import {
  Activity,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Zap,
  Cpu,
  Skull,
  TrendingUp,
  RotateCcw,
  ArrowRight,
} from 'lucide-react';

export const DashboardPage: React.FC<{
  onNavigate: (tab: string, extraId?: string) => void;
}> = ({ onNavigate }) => {
  const [metrics, setMetrics] = useState<SystemMetricsDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMetrics = async () => {
    try {
      const data = await api.metrics.getOverview();
      setMetrics(data);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load system metrics');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchMetrics();
    const interval = setInterval(() => {
      void fetchMetrics();
    }, 5000); // 5s live polling refresh
    return () => clearInterval(interval);
  }, []);

  if (isLoading && !metrics) {
    return <LoadingSpinner size="lg" label="Connecting to scheduler telemetry..." />;
  }

  if (error && !metrics) {
    return (
      <div className="p-8 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-center">
        <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto mb-2" />
        <h3 className="text-sm font-semibold text-rose-300">Cluster Telemetry Offline</h3>
        <p className="text-xs text-rose-400 mt-1">{error}</p>
        <div className="mt-4">
          <Button size="sm" variant="secondary" onClick={fetchMetrics}>
            Retry Connection
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Top Banner / Cluster Status */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-blue-950/40 via-[#0d1322] to-[#0f172a] border border-[#1e293b]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-white tracking-tight">System Telemetry & Operations</h1>
            <Badge variant="success" size="sm" dot>
              Live Telemetry
            </Badge>
          </div>
          <p className="text-xs text-gray-400 mt-1">
            Real-time throughput, queue backlogs, worker heartbeats, and failure classifications.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button size="sm" variant="secondary" onClick={() => onNavigate('queues')}>
            Manage Queues
          </Button>
          <Button size="sm" variant="primary" onClick={() => onNavigate('jobs')}>
            Job Explorer
          </Button>
        </div>
      </div>

      {/* Main KPI StatCards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Backlog (Depth)"
          value={metrics?.queueDepth ?? 0}
          subtitle={`${metrics?.queuedJobs ?? 0} queued • ${metrics?.runningJobs ?? 0} in-flight`}
          variant="blue"
          icon={<Layers className="w-5 h-5" />}
        />
        <StatCard
          title="Throughput"
          value={`${metrics?.jobsPerMinute ?? 0} /min`}
          subtitle="Processed over last 60 minutes"
          variant="emerald"
          icon={<TrendingUp className="w-5 h-5" />}
        />
        <StatCard
          title="Success Rate"
          value={`${metrics?.successRatePercent ?? 100}%`}
          subtitle={`${metrics?.completedJobs ?? 0} completed successfully`}
          variant="emerald"
          icon={<CheckCircle2 className="w-5 h-5" />}
        />
        <StatCard
          title="Dead Letter Queue"
          value={metrics?.deadLetterJobs ?? 0}
          subtitle={`${metrics?.failedJobs ?? 0} transient failures`}
          variant={metrics && metrics.deadLetterJobs > 0 ? 'rose' : 'default'}
          icon={<Skull className="w-5 h-5" />}
        />
      </div>

      {/* Secondary Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Average Latency"
          value={`${metrics?.averageExecutionDurationMs ?? 0} ms`}
          subtitle="Mean job execution time"
          icon={<Clock className="w-5 h-5" />}
        />
        <StatCard
          title="Worker Fleet"
          value={metrics?.activeWorkers ?? 0}
          subtitle={`${metrics?.staleWorkers ?? 0} stale/dead nodes`}
          variant={metrics && metrics.staleWorkers > 0 ? 'amber' : 'default'}
          icon={<Cpu className="w-5 h-5" />}
        />
        <StatCard
          title="Scheduled / Cron"
          value={metrics?.scheduledJobs ?? 0}
          subtitle="Pending delayed & recurring slots"
          icon={<Zap className="w-5 h-5" />}
        />
        <StatCard
          title="Retry Frequency"
          value={`${metrics?.retryRatePercent ?? 0}%`}
          subtitle="Jobs requiring 1+ retries"
          icon={<RotateCcw className="w-5 h-5" />}
        />
      </div>

      {/* Categorized Failure Modes Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card title="Error Classification Breakdown" subtitle="Distribution across 6 failure taxonomies" className="lg:col-span-2">
          {metrics && metrics.errorClassifications ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {Object.entries(metrics.errorClassifications).map(([key, count]) => (
                <div
                  key={key}
                  className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b] flex flex-col justify-between"
                >
                  <span className="text-[11px] font-mono text-gray-400 truncate">{key.replace('_', ' ')}</span>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-lg font-bold font-mono text-gray-100">{count}</span>
                    <Badge size="sm" variant={count > 0 ? (key.includes('ERROR') ? 'danger' : 'warning') : 'neutral'}>
                      {count > 0 ? 'Detected' : 'Zero'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-400">No failure data available.</p>
          )}
        </Card>

        {/* Quick Triage & Navigation Box */}
        <Card title="Operational Shortcuts" subtitle="Fast navigation across subsystems">
          <div className="space-y-2.5">
            <button
              onClick={() => onNavigate('dead-letter')}
              className="w-full flex items-center justify-between p-3 rounded-xl bg-[#131b2e] hover:bg-[#1a253f] border border-[#1e293b] text-left transition-colors cursor-pointer"
            >
              <div>
                <span className="text-xs font-semibold text-gray-200 block">Triage Dead Letter Queue</span>
                <span className="text-[11px] text-gray-400">Replay or resolve poison pill jobs</span>
              </div>
              <ArrowRight className="w-4 h-4 text-rose-400" />
            </button>

            <button
              onClick={() => onNavigate('workers')}
              className="w-full flex items-center justify-between p-3 rounded-xl bg-[#131b2e] hover:bg-[#1a253f] border border-[#1e293b] text-left transition-colors cursor-pointer"
            >
              <div>
                <span className="text-xs font-semibold text-gray-200 block">Inspect Worker Nodes</span>
                <span className="text-[11px] text-gray-400">View heartbeat freshness & capacity</span>
              </div>
              <ArrowRight className="w-4 h-4 text-blue-400" />
            </button>

            <button
              onClick={() => onNavigate('health')}
              className="w-full flex items-center justify-between p-3 rounded-xl bg-[#131b2e] hover:bg-[#1a253f] border border-[#1e293b] text-left transition-colors cursor-pointer"
            >
              <div>
                <span className="text-xs font-semibold text-gray-200 block">Check System Health</span>
                <span className="text-[11px] text-gray-400">Database latency & service status</span>
              </div>
              <ArrowRight className="w-4 h-4 text-emerald-400" />
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
};
