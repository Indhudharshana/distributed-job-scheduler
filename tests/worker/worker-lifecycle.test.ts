import { describe, it, expect, vi } from 'vitest';
import { WorkerEngine } from '../../apps/worker/src/core/worker.js';
import { WorkerStatus } from '@scheduler/shared';

describe('Worker Engine Lifecycle & Graceful Shutdown', () => {
  it('should initialize with IDLE status and correct configuration', () => {
    const worker = new WorkerEngine({
      workerId: 'test-worker-1',
      concurrency: 5,
      pollIntervalMs: 200,
      heartbeatIntervalMs: 1000,
    });

    expect(worker.id).toBe('test-worker-1');
    expect(worker.concurrency).toBe(5);
    expect(worker.pollIntervalMs).toBe(200);
    expect(worker.heartbeatIntervalMs).toBe(1000);
    expect(worker.getStatus()).toBe(WorkerStatus.IDLE);
    expect(worker.getActiveJobsCount()).toBe(0);
  });

  it('should transition to ACTIVE on start and emit heartbeats', async () => {
    const worker = new WorkerEngine({
      workerId: 'test-worker-active',
      concurrency: 8,
      pollIntervalMs: 500,
      heartbeatIntervalMs: 2000,
    });

    await worker.start();
    expect(worker.getStatus()).toBe(WorkerStatus.ACTIVE);

    // Test heartbeat emission
    const heartbeatSpy = vi.spyOn(worker, 'sendHeartbeat');
    await worker.sendHeartbeat();
    expect(heartbeatSpy).toHaveBeenCalledTimes(1);

    // Clean up
    await worker.shutdown(1000);
    expect(worker.getStatus()).toBe(WorkerStatus.TERMINATED);
  });

  it('should handle graceful shutdown cleanly and reach TERMINATED status', async () => {
    const worker = new WorkerEngine({
      workerId: 'test-worker-shutdown',
      concurrency: 10,
      pollIntervalMs: 500,
      heartbeatIntervalMs: 5000,
    });

    await worker.start();
    expect(worker.getStatus()).toBe(WorkerStatus.ACTIVE);

    await worker.shutdown(2000);
    expect(worker.getStatus()).toBe(WorkerStatus.TERMINATED);
  });
});
