import { JobStatus, JobStatusType } from '../constants/index.js';
import { ConflictError } from '../errors/index.js';

export const VALID_JOB_TRANSITIONS: Record<JobStatusType, JobStatusType[]> = {
  [JobStatus.SCHEDULED]: [JobStatus.QUEUED, JobStatus.CANCELLED],
  [JobStatus.QUEUED]: [JobStatus.CLAIMED, JobStatus.CANCELLED],
  [JobStatus.CLAIMED]: [JobStatus.RUNNING, JobStatus.QUEUED, JobStatus.CANCELLED],
  [JobStatus.RUNNING]: [
    JobStatus.COMPLETED,
    JobStatus.RETRY_WAITING,
    JobStatus.FAILED,
    JobStatus.DEAD_LETTER,
    JobStatus.TIMED_OUT,
    JobStatus.CANCELLED,
  ],
  [JobStatus.RETRY_WAITING]: [JobStatus.QUEUED, JobStatus.CANCELLED],
  [JobStatus.FAILED]: [JobStatus.QUEUED], // Manual retry
  [JobStatus.DEAD_LETTER]: [JobStatus.QUEUED], // Manual replay
  [JobStatus.CANCELLED]: [JobStatus.QUEUED], // Manual restart
  [JobStatus.TIMED_OUT]: [JobStatus.QUEUED], // Manual retry
  [JobStatus.COMPLETED]: [], // Terminal state
};

/**
 * Validates whether a state transition from `currentStatus` to `targetStatus` is permitted.
 * Throws a ConflictError if the transition is illegal according to the job lifecycle state machine.
 */
export function validateJobTransition(currentStatus: JobStatusType, targetStatus: JobStatusType): void {
  if (currentStatus === targetStatus) {
    return; // No-op transition
  }

  const allowed = VALID_JOB_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(targetStatus)) {
    throw new ConflictError(
      `Illegal job state transition: Cannot transition from '${currentStatus}' to '${targetStatus}'. Allowed target states from '${currentStatus}': [${allowed.join(', ') || 'none (terminal state)'}]`,
    );
  }
}

/**
 * Helper to check if a status is terminal
 */
export function isTerminalStatus(status: JobStatusType): boolean {
  return status === JobStatus.COMPLETED || status === JobStatus.CANCELLED || status === JobStatus.DEAD_LETTER;
}
