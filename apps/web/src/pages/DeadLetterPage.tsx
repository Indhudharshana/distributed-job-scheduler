import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { DeadLetterJobDTO } from '@scheduler/shared';
import { Card, Button, Badge, Modal } from '../components/ui/index.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { JsonViewer } from '../components/ui/JsonViewer.js';
import { ConfirmationDialog } from '../components/ui/ConfirmationDialog.js';
import { Skull, RotateCcw, CheckCircle, Eye, AlertOctagon, RefreshCw } from 'lucide-react';

export const DeadLetterPage: React.FC<{
  onNavigate: (tab: string, extraId?: string) => void;
}> = ({ onNavigate }) => {
  const [dlqItems, setDlqItems] = useState<DeadLetterJobDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isResolvedFilter, setIsResolvedFilter] = useState<boolean>(false);
  const [inspectDlq, setInspectDlq] = useState<DeadLetterJobDTO | null>(null);

  // Actions
  const [retryDlqId, setRetryDlqId] = useState<string | null>(null);
  const [resolveDlqId, setResolveDlqId] = useState<string | null>(null);
  const [resolveNotes, setResolveNotes] = useState('');
  const [isActing, setIsActing] = useState(false);

  const fetchDlq = async () => {
    try {
      const data = await api.deadLetter.list({ isResolved: isResolvedFilter });
      setDlqItems(data);
    } catch (err: any) {
      console.error('Failed to load DLQ items', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchDlq();
  }, [isResolvedFilter]);

  const handleRetry = async (id: string) => {
    setIsActing(true);
    try {
      await api.deadLetter.retry(id);
      setRetryDlqId(null);
      await fetchDlq();
    } catch (err: any) {
      alert(err.message || 'Failed to replay DLQ job');
    } finally {
      setIsActing(false);
    }
  };

  const handleResolve = async (id: string) => {
    setIsActing(true);
    try {
      await api.deadLetter.resolve(id, resolveNotes);
      setResolveDlqId(null);
      setResolveNotes('');
      await fetchDlq();
    } catch (err: any) {
      alert(err.message || 'Failed to resolve DLQ job');
    } finally {
      setIsActing(false);
    }
  };

  if (isLoading && dlqItems.length === 0) {
    return <LoadingSpinner size="lg" label="Scanning Dead Letter Queue..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-white tracking-tight">Dead Letter Queue (DLQ)</h1>
            <Badge variant="purple" size="sm">
              Poison Pill Triage
            </Badge>
          </div>
          <p className="text-xs text-gray-400 mt-1">
            Exhausted execution retries are quarantined here for manual root-cause inspection and replay.
          </p>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 rounded-xl bg-[#0f172a] border border-[#1e293b]">
            <button
              onClick={() => setIsResolvedFilter(false)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                !isResolvedFilter
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              Unresolved Quarantined
            </button>
            <button
              onClick={() => setIsResolvedFilter(true)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                isResolvedFilter
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              Resolved History
            </button>
          </div>

          <Button size="sm" variant="secondary" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchDlq}>
            Refresh
          </Button>
        </div>
      </div>

      {/* DLQ Table */}
      {dlqItems.length === 0 ? (
        <EmptyState
          title={isResolvedFilter ? 'No Resolved DLQ History' : 'Zero Poison Pill Jobs'}
          description={
            isResolvedFilter
              ? 'No dead letter jobs have been manually resolved yet.'
              : 'All background jobs are executing cleanly or recovering within standard retry backoffs.'
          }
          icon={<Skull className="w-8 h-8 text-rose-400" />}
        />
      ) : (
        <div className="rounded-2xl bg-[#0f172a] border border-[#1e293b] overflow-hidden shadow-lg">
          <table className="w-full text-left text-xs text-gray-300">
            <thead className="bg-[#0b0f19] border-b border-[#1e293b] text-gray-400 font-mono uppercase text-[10px]">
              <tr>
                <th className="px-6 py-3.5">Job ID</th>
                <th className="px-6 py-3.5">Failure Reason</th>
                <th className="px-6 py-3.5">Attempts</th>
                <th className="px-6 py-3.5">Failed At</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5 text-right">Triage Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e293b]/60">
              {dlqItems.map((item) => {
                const errObj = (item.originalError as any) || {};
                const errMsg = errObj.message || 'Fatal execution error';

                return (
                  <tr key={item.id} className="hover:bg-[#131b2e]/60">
                    <td className="px-6 py-4 font-mono font-semibold text-gray-100">
                      {item.jobId.slice(0, 10)}...
                    </td>
                    <td className="px-6 py-4 max-w-sm">
                      <span className="text-rose-400 font-medium font-mono truncate block">{errMsg}</span>
                    </td>
                    <td className="px-6 py-4 font-mono text-gray-300">
                      {item.attemptsCount} attempts exhausted
                    </td>
                    <td className="px-6 py-4 font-mono text-gray-400">
                      {new Date(item.failedAt).toLocaleString()}
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant={item.isResolved ? 'success' : 'danger'} size="sm">
                        {item.isResolved ? 'Resolved' : 'Quarantined'}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Eye className="w-3.5 h-3.5" />}
                          onClick={() => setInspectDlq(item)}
                        >
                          Trace
                        </Button>

                        {!item.isResolved && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<CheckCircle className="w-3.5 h-3.5 text-emerald-400" />}
                              onClick={() => setResolveDlqId(item.id)}
                            >
                              Dismiss
                            </Button>

                            <Button
                              size="sm"
                              variant="primary"
                              icon={<RotateCcw className="w-3.5 h-3.5" />}
                              onClick={() => setRetryDlqId(item.id)}
                            >
                              Replay
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Inspect Error Trace & Payload Modal */}
      {inspectDlq && (
        <Modal
          isOpen={!!inspectDlq}
          onClose={() => setInspectDlq(null)}
          title={`Dead Letter Inspection: ${inspectDlq.jobId}`}
          maxWidth="lg"
        >
          <div className="space-y-4">
            <JsonViewer title="Original Job Payload Snapshot" data={inspectDlq.payloadSnapshot} maxHeight="max-h-48" />
            <JsonViewer title="Fatal Error Stack Trace" data={inspectDlq.originalError} maxHeight="max-h-64" />

            <div className="flex items-center justify-between pt-4 border-t border-[#1e293b]">
              <Button size="sm" variant="secondary" onClick={() => onNavigate('job-details', inspectDlq.jobId)}>
                View Full Job Timeline
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setInspectDlq(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Replay Confirmation */}
      {retryDlqId && (
        <ConfirmationDialog
          isOpen={!!retryDlqId}
          onClose={() => setRetryDlqId(null)}
          onConfirm={() => void handleRetry(retryDlqId)}
          title="Replay Dead Letter Job?"
          message="This will mark the DLQ entry as resolved and immediately re-enqueue the job into the active queue for worker execution."
          confirmText="Replay & Re-Queue"
          variant="primary"
          isLoading={isActing}
        />
      )}

      {/* Resolve / Dismiss Modal with Notes */}
      {resolveDlqId && (
        <Modal isOpen={!!resolveDlqId} onClose={() => setResolveDlqId(null)} title="Acknowledge / Dismiss DLQ Entry">
          <div className="space-y-4">
            <p className="text-xs text-gray-300">
              Acknowledge and mark this dead-letter job as resolved without re-queueing it for execution.
            </p>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Resolution Notes (Optional)</label>
              <textarea
                value={resolveNotes}
                onChange={(e) => setResolveNotes(e.target.value)}
                rows={3}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
                placeholder="e.g. Invalid client payload, acknowledged by team."
              />
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button variant="secondary" size="sm" onClick={() => setResolveDlqId(null)}>
                Cancel
              </Button>
              <Button size="sm" variant="success" isLoading={isActing} onClick={() => void handleResolve(resolveDlqId)}>
                Mark Resolved
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
