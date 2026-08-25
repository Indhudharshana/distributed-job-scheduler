import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { QueueDTO, ProjectDTO } from '@scheduler/shared';
import { Card, Button, Badge, Modal } from '../components/ui/index.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { ConfirmationDialog } from '../components/ui/ConfirmationDialog.js';
import { Layers, Plus, Play, Pause, ArrowRight, Gauge, ShieldAlert } from 'lucide-react';

export const QueuesPage: React.FC<{
  onNavigate: (tab: string, extraId?: string) => void;
}> = ({ onNavigate }) => {
  const [projects, setProjects] = useState<ProjectDTO[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [queues, setQueues] = useState<QueueDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [pauseConfirmQueue, setPauseConfirmQueue] = useState<QueueDTO | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [priority, setPriority] = useState(50);
  const [concurrencyLimit, setConcurrencyLimit] = useState(10);
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchInitialData = async () => {
    try {
      const projList = await api.projects.list();
      setProjects(projList);
      if (projList.length > 0) {
        const defaultProjId = projList[0].id;
        setSelectedProjectId(defaultProjId);
        const qList = await api.queues.listByProject(defaultProjId);
        setQueues(qList);
      }
    } catch (err: any) {
      console.error('Failed to load queue data', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchInitialData();
  }, []);

  const handleSelectProject = async (projId: string) => {
    setSelectedProjectId(projId);
    setIsLoading(true);
    try {
      const qList = await api.queues.listByProject(projId);
      setQueues(qList);
    } finally {
      setIsLoading(false);
    }
  };

  const handleTogglePause = async (queue: QueueDTO) => {
    try {
      if (queue.isPaused) {
        await api.queues.resume(queue.id);
      } else {
        await api.queues.pause(queue.id);
      }
      // Refresh list
      const qList = await api.queues.listByProject(selectedProjectId);
      setQueues(qList);
      setPauseConfirmQueue(null);
    } catch (err: any) {
      alert(err.message || 'Failed to toggle queue circuit breaker');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId) return;
    setIsSubmitting(true);
    try {
      await api.queues.create(selectedProjectId, {
        name,
        priority: Number(priority),
        concurrencyLimit: Number(concurrencyLimit),
        description,
      });
      setIsCreateOpen(false);
      setName('');
      setPriority(50);
      setConcurrencyLimit(10);
      setDescription('');
      const qList = await api.queues.listByProject(selectedProjectId);
      setQueues(qList);
    } catch (err: any) {
      alert(err.message || 'Failed to create queue');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading && queues.length === 0) {
    return <LoadingSpinner size="lg" label="Loading queues..." />;
  }

  return (
    <div className="space-y-6">
      {/* Header & Project Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Queue Management</h1>
          <p className="text-xs text-gray-400 mt-1">Configure concurrency limits, priorities, and pause circuit breakers.</p>
        </div>

        <div className="flex items-center gap-3">
          {projects.length > 1 && (
            <select
              value={selectedProjectId}
              onChange={(e) => handleSelectProject(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[#0f172a] border border-[#1e293b] text-xs text-gray-200 focus:outline-none focus:border-blue-500"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  Project: {p.name}
                </option>
              ))}
            </select>
          )}

          <Button size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setIsCreateOpen(true)}>
            New Queue
          </Button>
        </div>
      </div>

      {/* Queues Table / Cards */}
      {queues.length === 0 ? (
        <EmptyState
          title="No Queues Configured"
          description="Create your first queue to start scheduling background jobs."
          actionText="Create Queue"
          onAction={() => setIsCreateOpen(true)}
          icon={<Layers className="w-8 h-8" />}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {queues.map((q) => (
            <Card key={q.id} className="flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-gray-100">{q.name}</span>
                    <Badge variant={q.isPaused ? 'danger' : 'success'} size="sm" dot>
                      {q.isPaused ? 'PAUSED' : 'ACTIVE'}
                    </Badge>
                  </div>
                  <Badge variant="purple" size="sm">
                    Priority {q.priority}
                  </Badge>
                </div>

                <p className="text-xs text-gray-400 line-clamp-2 mt-1">
                  {q.description || 'General background processing queue.'}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2 p-3 rounded-xl bg-[#080c16] border border-[#1e293b] text-xs">
                  <div>
                    <span className="text-[10px] text-gray-500 uppercase font-mono block">Concurrency</span>
                    <span className="font-bold text-gray-200 font-mono">{q.concurrencyLimit} workers</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-500 uppercase font-mono block">Depth</span>
                    <span className="font-bold text-blue-400 font-mono">
                      {(q.metrics?.queuedCount ?? 0) + (q.metrics?.runningCount ?? 0)} in-flight
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-[#1e293b] flex items-center justify-between gap-2">
                <Button
                  size="sm"
                  variant={q.isPaused ? 'success' : 'secondary'}
                  icon={q.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  onClick={() => {
                    if (q.isPaused) {
                      void handleTogglePause(q);
                    } else {
                      setPauseConfirmQueue(q);
                    }
                  }}
                >
                  {q.isPaused ? 'Resume' : 'Pause'}
                </Button>

                <button
                  onClick={() => onNavigate('queue-details', q.id)}
                  className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 font-medium transition-colors cursor-pointer"
                >
                  <Gauge className="w-3.5 h-3.5" />
                  <span>Stats & Telemetry</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Confirmation Dialog for Pausing Queue */}
      {pauseConfirmQueue && (
        <ConfirmationDialog
          isOpen={!!pauseConfirmQueue}
          onClose={() => setPauseConfirmQueue(null)}
          onConfirm={() => void handleTogglePause(pauseConfirmQueue)}
          title={`Pause Queue: ${pauseConfirmQueue.name}?`}
          message="Pausing this queue will immediately prevent workers from claiming pending jobs. In-flight jobs will finish execution."
          confirmText="Pause Queue"
          variant="danger"
        />
      )}

      {/* Create Queue Modal */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="Create New Queue">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Queue Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs font-mono focus:outline-none focus:border-blue-500"
              placeholder="e.g. email-notifications"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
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
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Concurrency Limit</label>
              <input
                type="number"
                min="1"
                max="1000"
                required
                value={concurrencyLimit}
                onChange={(e) => setConcurrencyLimit(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Description (Optional)</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              placeholder="What kind of workload will this queue process?"
            />
          </div>

          <div className="mt-6 flex justify-end gap-3">
            <Button variant="secondary" size="sm" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={isSubmitting}>
              Create Queue
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
