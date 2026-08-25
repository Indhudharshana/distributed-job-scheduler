import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { RetryPolicyDTO, RetryStrategy } from '@scheduler/shared';
import { Card, Button, Badge, Modal } from '../components/ui/index.js';
import { LoadingSpinner } from '../components/ui/LoadingSpinner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { RotateCcw, Plus, Calculator, ShieldCheck } from 'lucide-react';

export const RetryPoliciesPage: React.FC = () => {
  const [policies, setPolicies] = useState<RetryPolicyDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Form State
  const [name, setName] = useState('');
  const [strategy, setStrategy] = useState<'FIXED' | 'LINEAR' | 'EXPONENTIAL'>('EXPONENTIAL');
  const [maxAttempts, setMaxAttempts] = useState(3);
  const [initialDelayMs, setInitialDelayMs] = useState(1000);
  const [maxDelayMs, setMaxDelayMs] = useState(60000);
  const [backoffFactor, setBackoffFactor] = useState(2.0);
  const [enableJitter, setEnableJitter] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchPolicies = async () => {
    try {
      const data = await api.retryPolicies.list();
      setPolicies(data);
    } catch (err: any) {
      console.error('Failed to load retry policies', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchPolicies();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await api.retryPolicies.create({
        name,
        strategy,
        maxAttempts: Number(maxAttempts),
        initialDelayMs: Number(initialDelayMs),
        maxDelayMs: Number(maxDelayMs),
        backoffFactor: Number(backoffFactor),
        enableJitter,
      });
      setIsCreateOpen(false);
      setName('');
      await fetchPolicies();
    } catch (err: any) {
      alert(err.message || 'Failed to create retry policy');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading && policies.length === 0) {
    return <LoadingSpinner size="lg" label="Loading retry policies..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Retry Policies</h1>
          <p className="text-xs text-gray-400 mt-1">Mathematical backoff curves and retry ceilings for transient failure resilience.</p>
        </div>
        <Button size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setIsCreateOpen(true)}>
          New Policy
        </Button>
      </div>

      {/* Policy Cards Grid */}
      {policies.length === 0 ? (
        <EmptyState
          title="No Retry Policies"
          description="Create a retry policy to customize backoff delays and jitter."
          actionText="Create Policy"
          onAction={() => setIsCreateOpen(true)}
          icon={<RotateCcw className="w-8 h-8" />}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {policies.map((p) => (
            <Card key={p.id} className="flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-bold text-sm text-gray-100">{p.name}</span>
                  <Badge variant="purple" size="sm">
                    {p.strategy}
                  </Badge>
                </div>

                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex justify-between py-1.5 border-b border-[#1e293b]">
                    <span className="text-gray-400">Max Retry Attempts</span>
                    <span className="font-mono text-gray-200 font-medium">{p.maxAttempts} attempts</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#1e293b]">
                    <span className="text-gray-400">Initial Base Delay</span>
                    <span className="font-mono text-blue-400 font-medium">{p.initialDelayMs} ms</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#1e293b]">
                    <span className="text-gray-400">Maximum Delay Ceiling</span>
                    <span className="font-mono text-amber-400 font-medium">{p.maxDelayMs} ms</span>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <span className="text-gray-400">Full Jitter Randomization</span>
                    <Badge variant={p.enableJitter ? 'success' : 'neutral'} size="sm">
                      {p.enableJitter ? 'Enabled' : 'Disabled'}
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#1e293b] text-[11px] font-mono text-gray-500">
                {p.strategy === 'EXPONENTIAL' && `delay = min(base * ${p.backoffFactor}^(n-1), max)`}
                {p.strategy === 'LINEAR' && 'delay = min(base * n, max)'}
                {p.strategy === 'FIXED' && 'delay = base'}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Policy Modal */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="Create New Retry Policy">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Policy Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              placeholder="e.g. Critical Payments Backoff"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Backoff Strategy</label>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as any)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
            >
              <option value="EXPONENTIAL">EXPONENTIAL (Doubling / factor multiplier with jitter)</option>
              <option value="LINEAR">LINEAR (Scales linearly with attempt count)</option>
              <option value="FIXED">FIXED (Constant delay between attempts)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Max Attempts</label>
              <input
                type="number"
                min="1"
                max="20"
                required
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Initial Delay (ms)</label>
              <input
                type="number"
                min="100"
                required
                value={initialDelayMs}
                onChange={(e) => setInitialDelayMs(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Max Delay Ceiling (ms)</label>
              <input
                type="number"
                min="1000"
                required
                value={maxDelayMs}
                onChange={(e) => setMaxDelayMs(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Backoff Factor</label>
              <input
                type="number"
                step="0.5"
                min="1"
                max="10"
                required
                value={backoffFactor}
                onChange={(e) => setBackoffFactor(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-[#1e293b] text-gray-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <input
              type="checkbox"
              id="jitterCheck"
              checked={enableJitter}
              onChange={(e) => setEnableJitter(e.target.checked)}
              className="rounded bg-[#0b0f19] border-[#1e293b] text-blue-600 focus:ring-0"
            />
            <label htmlFor="jitterCheck" className="text-xs text-gray-300 cursor-pointer">
              Enable Full Jitter (Prevents thundering herd synchronizations)
            </label>
          </div>

          <div className="mt-6 flex justify-end gap-3">
            <Button variant="secondary" size="sm" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={isSubmitting}>
              Create Policy
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
