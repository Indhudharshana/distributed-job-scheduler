import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { JobDTO, JobExecutionDTO, JobLogDTO, JobRetryDTO, JobStatusType } from '@scheduler/shared';
import { Card, Button, Badge } from '../components/ui/index.js';
import { JsonViewer } from '../components/ui/JsonViewer.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import {
  ArrowLeft,
  RotateCcw,
  XCircle,
  Clock,
  Cpu,
  Terminal,
  Activity,
  Layers,
  CheckCircle2,
  AlertOctagon,
} from 'lucide-react';

export const JobDetailsPage: React.FC<{
  jobId: string;
  onNavigate: (tab: string, extraId?: string) => void;
}> = ({ jobId, onNavigate }) => {
  const [job, setJob] = useState<JobDTO | null>(null);
  const [executions, setExecutions] = useState<JobExecutionDTO[]>([]);
  const [retries, setRetries] = useState<JobRetryDTO[]>([]);
  const [logs, setLogs] = useState<JobLogDTO[]>([]);
  const [logFilter, setLogFilter] = useState<string>('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'payload' | 'executions' | 'retries' | 'logs'>('payload');

  const fetchJobData = async () => {
    try {
      const data = await api.jobs.get(jobId);
      setJob(data);
      setExecutions(data.executions || []);
      setRetries(data.retries || []);
      setLogs(data.logs || []);
    } catch (err: any) {
      console.error('Failed to load job details', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchJobData();
    const interval = setInterval(() => {
      void fetchJobData();
    }, 4000);
    return () => clearInterval(interval);
  }, [jobId]);

  const handleRetry = async () => {
    if (!job) return;
    try {
      await api.jobs.retry(job.id);
      await fetchJobData();
    } catch (err: any) {
      alert(err.message || 'Failed to retry job');
    }
  };

  const handleCancel = async () => {
    if (!job) return;
    try {
      await api.jobs.cancel(job.id);
      await fetchJobData();
    } catch (err: any) {
      alert(err.message || 'Failed to cancel job');
    }
  };

  if (isLoading && !job) {
    return <LoadingSpinner size="lg" label="Loading execution trace..." />;
  }

  if (!job) {
    return (
      <div className="p-8 text-center text-xs text-gray-400">
        Job trace not found or inaccessible.
        <div className="mt-4">
          <Button size="sm" onClick={() => onNavigate('jobs')}>
            Back to Jobs
          </Button>
        </div>
      </div>
    );
  }

  const filteredLogs = logs.filter((l) => (logFilter === 'ALL' ? true : l.level === logFilter));

  const getStatusVariant = (st: JobStatusType) => {
    switch (st) {
      case 'COMPLETED':
        return 'success';
      case 'RUNNING':
        return 'info';
      case 'QUEUED':
        return 'default';
      case 'FAILED':
      case 'TIMED_OUT':
        return 'danger';
      case 'RETRY_WAITING':
        return 'warning';
      case 'DEAD_LETTER':
        return 'purple';
      default:
        return 'neutral';
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('jobs')}
            className="p-2 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] border border-[#1e293b] text-gray-400 hover:text-gray-200 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold font-mono text-white tracking-tight">{job.name}</h1>
              <Badge variant={getStatusVariant(job.status)} size="sm" dot>
                {job.status}
              </Badge>
              <Badge variant="purple" size="sm">
                Priority {job.priority}
              </Badge>
            </div>
            <p className="text-xs font-mono text-gray-400 mt-1">
              Job ID: {job.id} • Handler: {job.handlerType}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {(job.status === 'FAILED' || job.status === 'DEAD_LETTER' || job.status === 'CANCELLED') && (
            <Button size="sm" variant="primary" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={handleRetry}>
              Manual Retry
            </Button>
          )}

          {(job.status === 'QUEUED' || job.status === 'SCHEDULED' || job.status === 'RETRY_WAITING') && (
            <Button size="sm" variant="danger" icon={<XCircle className="w-3.5 h-3.5" />} onClick={handleCancel}>
              Cancel Job
            </Button>
          )}
        </div>
      </div>

      {/* Execution Lifecycle Timeline Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-5 rounded-2xl bg-[#0f172a] border border-[#1e293b] text-xs">
        <div>
          <span className="text-gray-500 font-mono text-[10px] uppercase block">Created At</span>
          <span className="font-mono text-gray-200 font-semibold mt-0.5 block">
            {new Date(job.createdAt).toLocaleString()}
          </span>
        </div>
        <div>
          <span className="text-gray-500 font-mono text-[10px] uppercase block">Next Run Target</span>
          <span className="font-mono text-blue-400 font-semibold mt-0.5 block">
            {new Date(job.nextRunAt).toLocaleString()}
          </span>
        </div>
        <div>
          <span className="text-gray-500 font-mono text-[10px] uppercase block">Attempts / Max</span>
          <span className="font-mono text-amber-400 font-semibold mt-0.5 block">
            {job.attemptCount} / {job.maxAttempts}
          </span>
        </div>
        <div>
          <span className="text-gray-500 font-mono text-[10px] uppercase block">Worker Assigned</span>
          <span className="font-mono text-gray-300 font-semibold mt-0.5 block truncate">
            {job.claimedByWorkerId || 'Unassigned (Waiting in Queue)'}
          </span>
        </div>
      </div>

      {/* View Tabs */}
      <div className="flex items-center gap-2 border-b border-[#1e293b] pb-2 text-xs">
        {[
          { id: 'payload', label: 'Payload & Results' },
          { id: 'executions', label: `Execution Attempts (${executions.length})` },
          { id: 'retries', label: `Retry Calculations (${retries.length})` },
          { id: 'logs', label: `Stream Logs (${logs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as any)}
            className={`px-4 py-2 rounded-xl font-medium transition-all cursor-pointer ${
              activeTab === t.id
                ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30 font-semibold'
                : 'text-gray-400 hover:text-gray-200 hover:bg-[#131b2e]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Payload & Results */}
      {activeTab === 'payload' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <JsonViewer title="Job Payload (Input Arguments)" data={job.payload} maxHeight="max-h-96" />
          </div>
          <div className="space-y-4">
            {job.result ? (
              <JsonViewer title="Execution Output (Result)" data={job.result} maxHeight="max-h-48" />
            ) : null}
            {job.errorDetails ? (
              <JsonViewer title="Execution Failure Details" data={job.errorDetails} maxHeight="max-h-48" />
            ) : null}
            {!job.result && !job.errorDetails ? (
              <div className="p-8 border border-dashed border-[#1e293b] rounded-xl bg-[#080c16] text-center text-xs text-gray-500">
                Execution has not produced final results or errors yet.
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Tab 2: Execution Attempts Table */}
      {activeTab === 'executions' && (
        <div className="rounded-2xl bg-[#0f172a] border border-[#1e293b] overflow-hidden">
          <table className="w-full text-left text-xs text-gray-300">
            <thead className="bg-[#0b0f19] border-b border-[#1e293b] text-gray-400 font-mono uppercase text-[10px]">
              <tr>
                <th className="px-6 py-3.5">Attempt</th>
                <th className="px-6 py-3.5">Worker</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5">Started At</th>
                <th className="px-6 py-3.5">Duration</th>
                <th className="px-6 py-3.5">Memory</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e293b]/60">
              {executions.map((exec) => (
                <tr key={exec.id} className="hover:bg-[#131b2e]/60">
                  <td className="px-6 py-4 font-mono font-semibold text-gray-100">#{exec.attemptNumber}</td>
                  <td className="px-6 py-4 font-mono text-gray-400">{exec.workerId}</td>
                  <td className="px-6 py-4">
                    <Badge variant={exec.status === 'COMPLETED' ? 'success' : 'danger'} size="sm">
                      {exec.status}
                    </Badge>
                  </td>
                  <td className="px-6 py-4 font-mono">{new Date(exec.startedAt).toLocaleTimeString()}</td>
                  <td className="px-6 py-4 font-mono font-medium text-gray-200">
                    {exec.durationMs !== null ? `${exec.durationMs} ms` : 'In flight...'}
                  </td>
                  <td className="px-6 py-4 font-mono text-gray-400">
                    {exec.memoryUsageBytes ? `${Math.round(exec.memoryUsageBytes / 1024 / 1024)} MB` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 3: Mathematical Retries Table */}
      {activeTab === 'retries' && (
        <div className="rounded-2xl bg-[#0f172a] border border-[#1e293b] overflow-hidden">
          <table className="w-full text-left text-xs text-gray-300">
            <thead className="bg-[#0b0f19] border-b border-[#1e293b] text-gray-400 font-mono uppercase text-[10px]">
              <tr>
                <th className="px-6 py-3.5">Attempt</th>
                <th className="px-6 py-3.5">Backoff Strategy</th>
                <th className="px-6 py-3.5">Calculated Delay</th>
                <th className="px-6 py-3.5">Scheduled At</th>
                <th className="px-6 py-3.5">Failure Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e293b]/60">
              {retries.map((r) => (
                <tr key={r.id} className="hover:bg-[#131b2e]/60">
                  <td className="px-6 py-4 font-mono font-semibold text-gray-100">Attempt #{r.attemptNumber}</td>
                  <td className="px-6 py-4 font-mono">
                    <Badge variant="purple" size="sm">
                      {r.strategy}
                    </Badge>
                  </td>
                  <td className="px-6 py-4 font-mono text-amber-400 font-medium">{r.calculatedDelayMs} ms</td>
                  <td className="px-6 py-4 font-mono">{new Date(r.scheduledAt).toLocaleTimeString()}</td>
                  <td className="px-6 py-4 text-gray-400 truncate max-w-xs">{r.reason || 'Handler exception'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 4: Live Execution Stream Logs */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {['ALL', 'INFO', 'WARN', 'ERROR', 'DEBUG'].map((lvl) => (
              <button
                key={lvl}
                onClick={() => setLogFilter(lvl)}
                className={`px-3 py-1 rounded-lg text-xs font-mono font-medium transition-colors cursor-pointer ${
                  logFilter === lvl
                    ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <div className="rounded-2xl bg-[#060911] border border-[#1e293b] p-4 font-mono text-xs max-h-96 overflow-y-auto space-y-2">
            {filteredLogs.length === 0 ? (
              <p className="text-gray-500 text-center py-4">No logs recorded for this filter.</p>
            ) : (
              filteredLogs.map((l) => (
                <div key={l.id} className="flex items-start gap-3 leading-relaxed hover:bg-[#0c1220] p-1.5 rounded">
                  <span className="text-gray-500 shrink-0">{new Date(l.createdAt).toLocaleTimeString()}</span>
                  <Badge
                    size="sm"
                    variant={l.level === 'INFO' ? 'info' : l.level === 'WARN' ? 'warning' : l.level === 'ERROR' ? 'danger' : 'neutral'}
                  >
                    {l.level}
                  </Badge>
                  <span className="text-gray-200 flex-1">{l.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
