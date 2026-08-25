import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { JobDTO, QueueDTO, JobStatus, JobStatusType } from '@scheduler/shared';
import { Card, Button, Badge, Modal } from '../components/ui/index.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { ConfirmationDialog } from '../components/ui/ConfirmationDialog.js';
import {
  ListOrdered,
  Plus,
  Search,
  Filter,
  RotateCcw,
  XCircle,
  Eye,
  Clock,
  Zap,
  Layers,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

export const JobsPage: React.FC<{
  initialQueueId?: string;
  onNavigate: (tab: string, extraId?: string) => void;
}> = ({ initialQueueId, onNavigate }) => {
  const [jobs, setJobs] = useState<JobDTO[]>([]);
  const [queues, setQueues] = useState<QueueDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedQueueId, setSelectedQueueId] = useState<string>(initialQueueId || 'ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [isIngestOpen, setIsIngestOpen] = useState(false);

  // Ingestion Form State
  const [ingestType, setIngestType] = useState<'immediate' | 'delayed' | 'scheduled' | 'recurring' | 'batch'>('immediate');
  const [targetQueueId, setTargetQueueId] = useState<string>('');
  const [jobName, setJobName] = useState('process-payment-event');
  const [handlerType, setHandlerType] = useState('custom');
  const [priority, setPriority] = useState(50);
  const [payloadStr, setPayloadStr] = useState('{\n  "accountId": "acc_12345",\n  "amount": 2500\n}');
  const [delaySeconds, setDelaySeconds] = useState(30);
  const [scheduledAt, setScheduledAt] = useState(new Date(Date.now() + 3600000).toISOString().slice(0, 16));
  const [cronExpression, setCronExpression] = useState('*/5 * * * *');
  const [batchCount, setBatchCount] = useState(5);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Action Confirmation Dialogs
  const [cancelJobId, setCancelJobId] = useState<string | null>(null);
  const [retryJobId, setRetryJobId] = useState<string | null>(null);

  const fetchJobs = async () => {
    try {
      const params: Record<string, any> = { page, limit: 25 };
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (selectedQueueId !== 'ALL') params.queueId = selectedQueueId;
      if (searchQuery) params.search = searchQuery;

      const data = await api.jobs.list(params);
      setJobs(data);
    } catch (err: any) {
      console.error('Failed to load jobs', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchQueues = async () => {
    try {
      const projects = await api.projects.list();
      if (projects.length > 0) {
        const qList = await api.queues.listByProject(projects[0].id);
        setQueues(qList);
        if (qList.length > 0 && !targetQueueId) {
          setTargetQueueId(qList[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to fetch queues for dropdown', err);
    }
  };

  useEffect(() => {
    void fetchQueues();
  }, []);

  useEffect(() => {
    void fetchJobs();
  }, [page, statusFilter, selectedQueueId, searchQuery]);

  const handleCancel = async (jobId: string) => {
    try {
      await api.jobs.cancel(jobId);
      setCancelJobId(null);
      await fetchJobs();
    } catch (err: any) {
      alert(err.message || 'Failed to cancel job');
    }
  };

  const handleRetry = async (jobId: string) => {
    try {
      await api.jobs.retry(jobId);
      setRetryJobId(null);
      await fetchJobs();
    } catch (err: any) {
      alert(err.message || 'Failed to retry job');
    }
  };

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetQueueId) {
      alert('Please select a target queue');
      return;
    }

    let parsedPayload = {};
    try {
      parsedPayload = JSON.parse(payloadStr);
    } catch {
      alert('Invalid JSON payload');
      return;
    }

    setIsSubmitting(true);
    try {
      if (ingestType === 'immediate') {
        await api.jobs.createImmediate(targetQueueId, {
          name: jobName,
          handlerType,
          priority: Number(priority),
          payload: parsedPayload,
        });
      } else if (ingestType === 'delayed') {
        await api.jobs.createDelayed(targetQueueId, {
          name: jobName,
          handlerType,
          priority: Number(priority),
          payload: parsedPayload,
          delaySeconds: Number(delaySeconds),
        });
      } else if (ingestType === 'scheduled') {
        await api.jobs.createScheduled(targetQueueId, {
          name: jobName,
          handlerType,
          priority: Number(priority),
          payload: parsedPayload,
          scheduledAt: new Date(scheduledAt),
        });
      } else if (ingestType === 'recurring') {
        await api.jobs.createRecurring(targetQueueId, {
          name: jobName,
          handlerType,
          payload: parsedPayload,
          cronExpression,
          timezone: 'UTC',
        });
      } else if (ingestType === 'batch') {
        const jobsArray = Array.from({ length: Number(batchCount) }, (_, i) => ({
          name: `${jobName}-item-${i + 1}`,
          handlerType,
          priority: Number(priority),
          payload: { ...parsedPayload, index: i + 1 },
        }));
        await api.jobs.createBatch(targetQueueId, {
          batchName: `Batch-${jobName}`,
          jobs: jobsArray,
        });
      }

      setIsIngestOpen(false);
      await fetchJobs();
    } catch (err: any) {
      alert(err.message || 'Failed to enqueue job');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadgeVariant = (status: JobStatusType) => {
    switch (status) {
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
      case 'SCHEDULED':
        return 'neutral';
      case 'CANCELLED':
        return 'neutral';
      default:
        return 'default';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Job Explorer</h1>
          <p className="text-xs text-gray-400 mt-1">
            Search, filter, inspect execution timelines, and submit new jobs.
          </p>
        </div>

        <Button size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setIsIngestOpen(true)}>
          Submit Job
        </Button>
      </div>

      {/* Filters Bar */}
      <div className="p-4 rounded-2xl bg-[#0f172a] border border-[#1e293b] flex flex-col md:flex-row gap-4 justify-between items-center">
        {/* Search */}
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search job name or handler..."
            className="w-full pl-9 pr-3.5 py-1.5 rounded-xl bg-[#070b14] border border-[#1e293b] text-xs text-gray-200 focus:outline-none focus:border-blue-500"
          />
        </div>

        {/* Status Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full md:w-auto pb-1 md:pb-0">
          {[
            'ALL',
            'QUEUED',
            'RUNNING',
            'COMPLETED',
            'FAILED',
            'RETRY_WAITING',
            'DEAD_LETTER',
            'SCHEDULED',
          ].map((st) => (
            <button
              key={st}
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-colors cursor-pointer shrink-0 ${
                statusFilter === st
                  ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-[#131b2e]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Jobs Table */}
      {isLoading && jobs.length === 0 ? (
        <LoadingSpinner size="lg" label="Searching jobs..." />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="No Matching Jobs Found"
          description="Try adjusting your status or search filters, or submit a new job."
          actionText="Submit Job"
          onAction={() => setIsIngestOpen(true)}
          icon={<ListOrdered className="w-8 h-8" />}
        />
      ) : (
        <div className="rounded-2xl bg-[#0f172a] border border-[#1e293b] overflow-hidden shadow-lg">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-gray-300">
              <thead className="bg-[#0b0f19] border-b border-[#1e293b] text-gray-400 font-mono uppercase text-[10px]">
                <tr>
                  <th className="px-6 py-3.5">Job</th>
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5">Priority</th>
                  <th className="px-6 py-3.5">Attempts</th>
                  <th className="px-6 py-3.5">Scheduled / Next Run</th>
                  <th className="px-6 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1e293b]/60">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-[#131b2e]/60 transition-colors">
                    <td className="px-6 py-4">
                      <div className="font-semibold text-gray-100">{job.name}</div>
                      <div className="text-[11px] font-mono text-gray-400 mt-0.5">
                        {job.handlerType} • ID: {job.id.slice(0, 8)}...
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant={getStatusBadgeVariant(job.status)} size="sm">
                        {job.status}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 font-mono font-medium">{job.priority}</td>
                    <td className="px-6 py-4 font-mono">
                      {job.attemptCount} / {job.maxAttempts}
                    </td>
                    <td className="px-6 py-4 font-mono text-gray-400">
                      {new Date(job.nextRunAt).toLocaleTimeString()}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => onNavigate('job-details', job.id)}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-blue-400 hover:bg-blue-500/10 transition-colors cursor-pointer"
                          title="View Execution Trace"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {(job.status === 'QUEUED' || job.status === 'SCHEDULED' || job.status === 'RETRY_WAITING') && (
                          <button
                            onClick={() => setCancelJobId(job.id)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            title="Cancel Job"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}

                        {(job.status === 'FAILED' || job.status === 'DEAD_LETTER' || job.status === 'CANCELLED') && (
                          <button
                            onClick={() => setRetryJobId(job.id)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-amber-400 hover:bg-amber-500/10 transition-colors cursor-pointer"
                            title="Manual Retry"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          <div className="px-6 py-3.5 border-t border-[#1e293b] flex items-center justify-between text-xs text-gray-400">
            <span>Page {page}</span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                icon={<ChevronLeft className="w-3.5 h-3.5" />}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={jobs.length < 25}
                onClick={() => setPage(page + 1)}
                icon={<ChevronRight className="w-3.5 h-3.5" />}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Confirmation */}
      {cancelJobId && (
        <ConfirmationDialog
          isOpen={!!cancelJobId}
          onClose={() => setCancelJobId(null)}
          onConfirm={() => void handleCancel(cancelJobId)}
          title="Cancel Job Execution?"
          message="Are you sure you want to cancel this pending job? It will not be picked up by any workers."
          confirmText="Cancel Job"
          variant="danger"
        />
      )}

      {/* Retry Confirmation */}
      {retryJobId && (
        <ConfirmationDialog
          isOpen={!!retryJobId}
          onClose={() => setRetryJobId(null)}
          onConfirm={() => void handleRetry(retryJobId)}
          title="Manually Re-Queue Job?"
          message="This job will immediately transition to QUEUED and be assigned to the next available worker."
          confirmText="Re-Queue Job"
          variant="primary"
        />
      )}

      {/* Ingestion Modal Supporting All 5 Types */}
      <Modal isOpen={isIngestOpen} onClose={() => setIsIngestOpen(false)} title="Submit New Job" maxWidth="lg">
        {/* Ingestion Type Tabs */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#080c16] border border-[#1e293b] mb-4 overflow-x-auto">
          {[
            { id: 'immediate', label: 'Immediate' },
            { id: 'delayed', label: 'Delayed' },
            { id: 'scheduled', label: 'Timestamp' },
            { id: 'recurring', label: 'Recurring Cron' },
            { id: 'batch', label: 'Batch (1K)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setIngestType(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                ingestType === tab.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleIngest} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Target Queue</label>
              <select
                required
                value={targetQueueId}
                onChange={(e) => setTargetQueueId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              >
                {queues.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name} (Priority {q.priority})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Handler Type</label>
              <select
                value={handlerType}
                onChange={(e) => setHandlerType(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs font-mono focus:outline-none focus:border-blue-500"
              >
                <option value="custom">custom (general user task)</option>
                <option value="email.welcome">email.welcome</option>
                <option value="computation">computation (math)</option>
                <option value="webhook">webhook (HTTP call)</option>
                <option value="echo">echo (payload mirror)</option>
                <option value="fail">fail (simulate backoff/DLQ)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Job Name</label>
              <input
                type="text"
                required
                value={jobName}
                onChange={(e) => setJobName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
                placeholder="e.g. sync-user-account"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Priority (1–100)</label>
              <input
                type="number"
                min="1"
                max="100"
                required
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Conditional Fields based on Ingestion Type */}
          {ingestType === 'delayed' && (
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Delay Duration (Seconds)</label>
              <input
                type="number"
                min="1"
                required
                value={delaySeconds}
                onChange={(e) => setDelaySeconds(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          {ingestType === 'scheduled' && (
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Scheduled Time (Target Execution)</label>
              <input
                type="datetime-local"
                required
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          {ingestType === 'recurring' && (
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Cron Expression (5-part)</label>
              <input
                type="text"
                required
                value={cronExpression}
                onChange={(e) => setCronExpression(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs font-mono focus:outline-none focus:border-blue-500"
                placeholder="*/5 * * * *"
              />
              <span className="text-[10px] text-gray-500 mt-1 block">e.g. `0 0 * * *` (Daily) or `*/5 * * * *` (Every 5 mins)</span>
            </div>
          )}

          {ingestType === 'batch' && (
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Batch Size (1–1,000)</label>
              <input
                type="number"
                min="1"
                max="1000"
                required
                value={batchCount}
                onChange={(e) => setBatchCount(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Payload (JSON)</label>
            <textarea
              required
              rows={4}
              value={payloadStr}
              onChange={(e) => setPayloadStr(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="mt-6 flex justify-end gap-3">
            <Button variant="secondary" size="sm" onClick={() => setIsIngestOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={isSubmitting}>
              Enqueue Job
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
