import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { QueueDTO, QueueStatsDTO } from '@scheduler/shared';
import { Card, Button, Badge } from '../components/ui/index.js';
import { StatCard } from '../components/ui/StatCard.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import { ArrowLeft, Play, Pause, Layers, TrendingUp, CheckCircle2, Clock, Skull, Zap } from 'lucide-react';

export const QueueDetailsPage: React.FC<{
  queueId: string;
  onNavigate: (tab: string, extraId?: string) => void;
}> = ({ queueId, onNavigate }) => {
  const [queue, setQueue] = useState<QueueDTO | null>(null);
  const [stats, setStats] = useState<QueueStatsDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchQueueData = async () => {
    try {
      const [qData, sData] = await Promise.all([
        api.queues.get(queueId),
        api.queues.getStats(queueId),
      ]);
      setQueue(qData);
      setStats(sData);
    } catch (err: any) {
      console.error('Failed to load queue details', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchQueueData();
    const interval = setInterval(() => {
      void fetchQueueData();
    }, 5000);
    return () => clearInterval(interval);
  }, [queueId]);

  const handleTogglePause = async () => {
    if (!queue) return;
    try {
      if (queue.isPaused) {
        await api.queues.resume(queue.id);
      } else {
        await api.queues.pause(queue.id);
      }
      await fetchQueueData();
    } catch (err: any) {
      alert(err.message || 'Failed to toggle pause');
    }
  };

  if (isLoading && !queue) {
    return <LoadingSpinner size="lg" label="Loading queue telemetry..." />;
  }

  if (!queue || !stats) {
    return (
      <div className="p-8 text-center text-xs text-gray-400">
        Queue not found or inaccessible.
        <div className="mt-4">
          <Button size="sm" onClick={() => onNavigate('queues')}>
            Back to Queues
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('queues')}
            className="p-2 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] border border-[#1e293b] text-gray-400 hover:text-gray-200 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold font-mono text-white tracking-tight">{queue.name}</h1>
              <Badge variant={queue.isPaused ? 'danger' : 'success'} size="sm" dot>
                {queue.isPaused ? 'PAUSED' : 'ACTIVE'}
              </Badge>
              <Badge variant="purple" size="sm">
                Priority {queue.priority}
              </Badge>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              {queue.description || 'Configured with cluster-wide concurrency control.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant={queue.isPaused ? 'success' : 'danger'}
            icon={queue.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            onClick={handleTogglePause}
          >
            {queue.isPaused ? 'Resume Processing' : 'Pause Queue'}
          </Button>

          <Button
            size="sm"
            variant="primary"
            onClick={() => onNavigate('jobs', queue.id)}
          >
            Explore Jobs
          </Button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Active Backlog"
          value={stats.counts.queued + stats.counts.running}
          subtitle={`${stats.counts.queued} queued • ${stats.counts.running} running`}
          variant="blue"
          icon={<Layers className="w-5 h-5" />}
        />
        <StatCard
          title="Throughput Rate"
          value={`${stats.metrics.throughputJobsPerHour} /hr`}
          subtitle="Processed hourly window"
          variant="emerald"
          icon={<TrendingUp className="w-5 h-5" />}
        />
        <StatCard
          title="Success Rate"
          value={`${stats.metrics.successRatePercent}%`}
          subtitle={`${stats.counts.completed} total successful runs`}
          variant="emerald"
          icon={<CheckCircle2 className="w-5 h-5" />}
        />
        <StatCard
          title="Dead Letter Backlog"
          value={stats.counts.deadLetter}
          subtitle={`${stats.counts.failed} failures recorded`}
          variant={stats.counts.deadLetter > 0 ? 'rose' : 'default'}
          icon={<Skull className="w-5 h-5" />}
        />
      </div>

      {/* Queue Details Matrix & Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card title="Queue Execution State Breakdown" subtitle="Detailed lifecycle breakdown" className="lg:col-span-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b]">
              <span className="text-gray-400 block font-mono">QUEUED</span>
              <span className="text-lg font-bold font-mono text-blue-400 mt-1 block">{stats.counts.queued}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b]">
              <span className="text-gray-400 block font-mono">RUNNING</span>
              <span className="text-lg font-bold font-mono text-cyan-400 mt-1 block">{stats.counts.running}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b]">
              <span className="text-gray-400 block font-mono">COMPLETED</span>
              <span className="text-lg font-bold font-mono text-emerald-400 mt-1 block">{stats.counts.completed}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b]">
              <span className="text-gray-400 block font-mono">FAILED</span>
              <span className="text-lg font-bold font-mono text-rose-400 mt-1 block">{stats.counts.failed}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b]">
              <span className="text-gray-400 block font-mono">RETRY_WAITING</span>
              <span className="text-lg font-bold font-mono text-amber-400 mt-1 block">{stats.counts.retryWaiting}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b]">
              <span className="text-gray-400 block font-mono">DEAD_LETTER</span>
              <span className="text-lg font-bold font-mono text-purple-400 mt-1 block">{stats.counts.deadLetter}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b]">
              <span className="text-gray-400 block font-mono">SCHEDULED</span>
              <span className="text-lg font-bold font-mono text-gray-300 mt-1 block">{stats.counts.scheduled}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#080c16] border border-[#1e293b]">
              <span className="text-gray-400 block font-mono">TOTAL RECORDED</span>
              <span className="text-lg font-bold font-mono text-white mt-1 block">{stats.counts.total}</span>
            </div>
          </div>
        </Card>

        {/* Configuration Profile */}
        <Card title="Configuration Profile" subtitle="Hardware & concurrency bounds">
          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-2 border-b border-[#1e293b]">
              <span className="text-gray-400">Concurrency Ceiling</span>
              <span className="font-mono text-gray-200 font-semibold">{queue.concurrencyLimit} workers</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#1e293b]">
              <span className="text-gray-400">Scheduling Priority</span>
              <span className="font-mono text-gray-200 font-semibold">{queue.priority} / 100</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#1e293b]">
              <span className="text-gray-400">Average Duration</span>
              <span className="font-mono text-gray-200 font-semibold">{stats.metrics.avgDurationMs} ms</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-gray-400">P95 Latency</span>
              <span className="font-mono text-gray-200 font-semibold">{stats.metrics.p95DurationMs} ms</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
