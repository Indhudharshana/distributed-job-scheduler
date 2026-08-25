import { describe, it, expect } from 'vitest';
import { validateJobTransition, isTerminalStatus } from '../../packages/shared/src/utils/state-machine.js';
import { JobStatus } from '../../packages/shared/src/constants/index.js';
import { ConflictError } from '../../packages/shared/src/errors/index.js';

describe('Unit Test: Job Lifecycle State Machine Transitions', () => {
  describe('Valid State Transitions', () => {
    it('should permit identical no-op transitions without throwing', () => {
      expect(() => validateJobTransition(JobStatus.QUEUED, JobStatus.QUEUED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.RUNNING, JobStatus.RUNNING)).not.toThrow();
    });

    it('should permit SCHEDULED -> QUEUED and SCHEDULED -> CANCELLED', () => {
      expect(() => validateJobTransition(JobStatus.SCHEDULED, JobStatus.QUEUED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.SCHEDULED, JobStatus.CANCELLED)).not.toThrow();
    });

    it('should permit QUEUED -> CLAIMED and QUEUED -> CANCELLED', () => {
      expect(() => validateJobTransition(JobStatus.QUEUED, JobStatus.CLAIMED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.QUEUED, JobStatus.CANCELLED)).not.toThrow();
    });

    it('should permit CLAIMED -> RUNNING, CLAIMED -> QUEUED, and CLAIMED -> CANCELLED', () => {
      expect(() => validateJobTransition(JobStatus.CLAIMED, JobStatus.RUNNING)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.CLAIMED, JobStatus.QUEUED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.CLAIMED, JobStatus.CANCELLED)).not.toThrow();
    });

    it('should permit RUNNING to reach valid exit states (COMPLETED, RETRY_WAITING, FAILED, DEAD_LETTER, TIMED_OUT, CANCELLED)', () => {
      expect(() => validateJobTransition(JobStatus.RUNNING, JobStatus.COMPLETED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.RUNNING, JobStatus.RETRY_WAITING)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.RUNNING, JobStatus.FAILED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.RUNNING, JobStatus.DEAD_LETTER)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.RUNNING, JobStatus.TIMED_OUT)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.RUNNING, JobStatus.CANCELLED)).not.toThrow();
    });

    it('should permit manual replay/retry from FAILED, DEAD_LETTER, CANCELLED, and TIMED_OUT back to QUEUED', () => {
      expect(() => validateJobTransition(JobStatus.FAILED, JobStatus.QUEUED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.DEAD_LETTER, JobStatus.QUEUED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.CANCELLED, JobStatus.QUEUED)).not.toThrow();
      expect(() => validateJobTransition(JobStatus.TIMED_OUT, JobStatus.QUEUED)).not.toThrow();
    });
  });

  describe('Illegal State Transitions (ConflictError)', () => {
    it('should throw ConflictError when attempting to transition from COMPLETED (terminal state)', () => {
      expect(() => validateJobTransition(JobStatus.COMPLETED, JobStatus.QUEUED)).toThrow(ConflictError);
      expect(() => validateJobTransition(JobStatus.COMPLETED, JobStatus.RUNNING)).toThrow(ConflictError);
      expect(() => validateJobTransition(JobStatus.COMPLETED, JobStatus.CANCELLED)).toThrow(ConflictError);
    });

    it('should throw ConflictError on invalid leap transitions (e.g. QUEUED -> COMPLETED directly without running)', () => {
      expect(() => validateJobTransition(JobStatus.QUEUED, JobStatus.COMPLETED)).toThrow(ConflictError);
      expect(() => validateJobTransition(JobStatus.SCHEDULED, JobStatus.RUNNING)).toThrow(ConflictError);
      expect(() => validateJobTransition(JobStatus.CLAIMED, JobStatus.COMPLETED)).toThrow(ConflictError);
    });
  });

  describe('Terminal Status Evaluation', () => {
    it('should identify COMPLETED, CANCELLED, and DEAD_LETTER as terminal states', () => {
      expect(isTerminalStatus(JobStatus.COMPLETED)).toBe(true);
      expect(isTerminalStatus(JobStatus.CANCELLED)).toBe(true);
      expect(isTerminalStatus(JobStatus.DEAD_LETTER)).toBe(true);

      expect(isTerminalStatus(JobStatus.QUEUED)).toBe(false);
      expect(isTerminalStatus(JobStatus.RUNNING)).toBe(false);
      expect(isTerminalStatus(JobStatus.SCHEDULED)).toBe(false);
      expect(isTerminalStatus(JobStatus.CLAIMED)).toBe(false);
    });
  });
});
