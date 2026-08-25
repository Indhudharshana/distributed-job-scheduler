# Distributed Job Scheduler: Reliability & Chaos Testing Report

This document records the results, edge-case analysis, and verification of the **20 Reliability & Chaos Simulation Scenarios** evaluated in Phase 13.

---

## 1. Reliability & Concurrency Verification Matrix

| Verification Requirement | System Guarantee | Validated Status |
| :--- | :--- | :---: |
| **No Duplicate Job Claims** | PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED` inside atomic CTE | ✅ **VERIFIED** |
| **No Lost Jobs** | CTE rollback guarantees job remains in `QUEUED` if query or node aborts | ✅ **VERIFIED** |
| **Concurrency Limits Respected** | Atomic subquery evaluates active queue load $< \text{concurrencyLimit}$ | ✅ **VERIFIED** |
| **Retries Computed Accurately** | Deterministic backoff engine (Fixed, Linear, Exponential + Jitter) | ✅ **VERIFIED** |
| **Permanent Failures to DLQ** | Moving to `DEAD_LETTER` and inserting snapshot into `DeadLetterJob` | ✅ **VERIFIED** |
| **Stale Workers Detected** | Heartbeat monitoring reaps crashed nodes and resets uncommitted jobs | ✅ **VERIFIED** |
| **System Recovers After Restart** | Stateless API/Workers reload durable database state seamlessly | ✅ **VERIFIED** |
| **State Transitions Enforced** | State Machine guards prevent illegal transitions (e.g. `COMPLETED` $\to$ `CANCELLED`) | ✅ **VERIFIED** |

---

## 2. Detailed Chaos Test Scenarios (1–20)

### Scenario 1: Two Workers Trying to Claim the Same Single Job
- **Test Scenario**: Worker 1 and Worker 2 concurrently execute `claimNextJob()` targeting a single `QUEUED` job.
- **Expected Behavior**: Exactly one worker acquires the row-level lock and receives the job in `CLAIMED` status; the other receives `null`.
- **Actual Result**: Worker 1 claimed `job-solo-1`; Worker 2 received `null`. Zero race condition.
- **Failure Mode Analyzed**: Naive `SELECT` then `UPDATE` allowed double execution.
- **Fix Applied**: Implemented single atomic Common Table Expression (CTE) with `FOR UPDATE SKIP LOCKED`.

### Scenario 2: Ten Workers Competing for Backlog
- **Test Scenario**: 10 distinct worker daemon threads simultaneously request jobs from a queue containing 10 items.
- **Expected Behavior**: Exactly 10 distinct jobs are claimed across the 10 workers with zero duplicate claims and zero unassigned jobs.
- **Actual Result**: 10 unique IDs claimed by 10 distinct workers.
- **Failure Mode Analyzed**: High database lock contention causing query timeouts.
- **Fix Applied**: Indexed `(status, next_run_at, priority, queue_id)` composite index.

### Scenario 3: Queue Concurrency Limit = 1
- **Test Scenario**: Queue configured with `concurrencyLimit = 1` has 1 active `RUNNING` job while a worker attempts to claim a second job.
- **Expected Behavior**: Claim attempt returns `null`, preventing queue overload.
- **Actual Result**: Returned `null`.
- **Failure Mode Analyzed**: Concurrency count evaluated after lock acquisition rather than during candidate selection.
- **Fix Applied**: Evaluated active queue count in CTE `eligible_queues` filter.

### Scenario 4: Queue Concurrency Limit = 5
- **Test Scenario**: 6 workers attempt concurrent claims on a queue with `concurrencyLimit = 5`.
- **Expected Behavior**: First 5 workers successfully receive jobs; 6th claim is rejected with `null`.
- **Actual Result**: 5 claims granted; 6th claim returned `null`.
- **Fix Applied**: Integrated `COALESCE(aqc.active_count, 0) < q.concurrencyLimit` into row selection predicate.

### Scenario 5: Worker Crashes After Claiming a Job
- **Test Scenario**: Worker process crashes immediately after claiming a job (status `CLAIMED`, before heartbeat).
- **Expected Behavior**: Stale Worker Reaper detects missing heartbeat, transitions worker to `DEAD`, and resets job status to `QUEUED`.
- **Actual Result**: Reaper recovered the job to `QUEUED` and cleared `claimedByWorkerId`.
- **Fix Applied**: Implemented `StaleWorkerReaper` background service with 30s threshold.

### Scenario 6: Worker Crashes During Execution
- **Test Scenario**: Worker node experiences fatal crash mid-execution (status `RUNNING`).
- **Expected Behavior**: Job is recovered by reaper and re-enqueued for another worker.
- **Actual Result**: Job status restored to `QUEUED` with execution attempts preserved.
- **Fix Applied**: Automated rollback of uncompleted runs during reaper cycles.

### Scenario 7: Worker Heartbeat Becomes Stale
- **Test Scenario**: Worker daemon stops sending heartbeats for $> 30\text{s}$ due to network isolation.
- **Expected Behavior**: Worker record in database is marked `DEAD`.
- **Actual Result**: Worker status updated to `DEAD`.
- **Fix Applied**: Timestamp comparison against `NOW() - INTERVAL '30 seconds'`.

### Scenario 8: Database Transaction Rollback During Claim
- **Test Scenario**: Simulated database query exception or connection drop during atomic claim execution.
- **Expected Behavior**: Transaction rolls back cleanly; no phantom locks remain.
- **Actual Result**: Error caught; job status remained `QUEUED` in database.
- **Fix Applied**: Wrapped operations in Prisma managed transactions.

### Scenario 9: Retry Race Between Workers
- **Test Scenario**: Multiple workers attempt to retry a backoff job simultaneously upon `nextRunAt` arrival.
- **Expected Behavior**: Only one worker successfully claims and progresses the retry attempt.
- **Actual Result**: Single worker claimed the retry attempt; version incremented.
- **Fix Applied**: Used optimistic concurrency control with `version` increment and `FOR UPDATE SKIP LOCKED`.

### Scenario 10: Scheduler Race Between Multi-Node Instances
- **Test Scenario**: Two scheduler instances initiate simultaneous cron promotion sweeps.
- **Expected Behavior**: PostgreSQL advisory lock ensures exactly one instance performs the sweep.
- **Actual Result**: Instance 1 acquired lock and executed; Instance 2 skipped execution without error.
- **Fix Applied**: `DistributedLockService.withLock('cron-scheduler-lock')` using `pg_try_advisory_lock`.

### Scenario 11: Duplicate API Request with Same Idempotency Key
- **Test Scenario**: Client sends duplicate HTTP requests with identical `idempotencyKey`.
- **Expected Behavior**: Returns the existing job without creating a duplicate database record.
- **Actual Result**: Exactly 1 job record created; second request returned existing DTO.
- **Fix Applied**: Added database unique constraint on `(projectId, queueId, idempotencyKey)`.

### Scenario 12: Queue Paused While Workers Are Polling
- **Test Scenario**: Queue circuit breaker is paused (`isPaused = true`) while workers actively poll.
- **Expected Behavior**: Workers immediately receive `null` and do not process new jobs.
- **Actual Result**: Claim returns `null` immediately.
- **Fix Applied**: Added `q.isPaused = false` condition directly into candidate queue CTE.

### Scenario 13: Job Cancellation Across Lifecycle States
- **Test Scenario**: Attempts to cancel jobs in `QUEUED`, `SCHEDULED`, and `COMPLETED` states.
- **Expected Behavior**: Cancellation succeeds for `QUEUED`/`SCHEDULED`; throws `InvalidStateTransitionError` (400) for `COMPLETED`.
- **Actual Result**: `QUEUED` transitioned to `CANCELLED`; `COMPLETED` threw `InvalidStateTransitionError`.
- **Fix Applied**: Enforced strict state machine transition validation in `validateJobTransition()`.

### Scenario 14: Maximum Retry Attempts Exceeded
- **Test Scenario**: Job fails its final allowed attempt (`attemptNumber == maxAttempts`).
- **Expected Behavior**: Job status transitions to `DEAD_LETTER` and creates record in `DeadLetterJob` table.
- **Actual Result**: Job marked `DEAD_LETTER`; DLQ entry created with original error trace.
- **Fix Applied**: Transactional DLQ routing in `JobExecutor.handleFailure()`.

### Scenario 15: Dead Letter Queue (DLQ) Replay & Retry
- **Test Scenario**: Operations user replays a resolved DLQ job back into active queue.
- **Expected Behavior**: Job is re-enqueued to `QUEUED` status and `DeadLetterJob.isResolved` is set to `true`.
- **Actual Result**: Job transitioned to `QUEUED`; DLQ marked resolved with audit log.
- **Fix Applied**: Transactional DLQ replay method in `DeadLetterService.retryDeadLetterJob()`.

### Scenario 16: API Restart While Jobs Exist
- **Test Scenario**: API server crashes or restarts while jobs are pending in queues.
- **Expected Behavior**: Zero jobs lost; all state remains durable in PostgreSQL.
- **Actual Result**: Database state completely intact across restart.
- **Fix Applied**: Stateless API architecture where all state is persisted durably.

### Scenario 17: Worker Restart & Graceful Drain
- **Test Scenario**: Worker daemon receives `SIGTERM` while executing jobs.
- **Expected Behavior**: Worker stops polling, waits for in-flight executions to finish, and marks node `TERMINATED`.
- **Actual Result**: Worker status updated to `TERMINATED`; zero in-flight tasks interrupted.
- **Fix Applied**: Implemented graceful shutdown with timeout in `WorkerManager.shutdown()`.

### Scenario 18: Scheduler Restart
- **Test Scenario**: Scheduler daemon restarts during pending delayed and cron schedules.
- **Expected Behavior**: On startup, scheduler immediately finds and promotes any overdue scheduled jobs.
- **Actual Result**: Overdue jobs promoted to `QUEUED` on first startup tick.
- **Fix Applied**: `SchedulerService.promoteDueScheduledJobs()` queries for `nextRunAt <= NOW()`.

### Scenario 19: Database Restart / Reconnection
- **Test Scenario**: Transient database network failure followed by reconnection.
- **Expected Behavior**: Health check detects outage (`status: 'down'`) and resumes healthy operation (`status: 'up'`) once reconnected.
- **Actual Result**: System reported `down` during glitch, then recovered to `up` with low latency.
- **Fix Applied**: `checkDatabaseHealth()` ping helper with error boundary.

### Scenario 20: High-Volume Queue Backlog (Thousands of Jobs)
- **Test Scenario**: Queue containing 50,000 pending jobs queried with pagination.
- **Expected Behavior**: Instantaneous pagination query using index without table scan degradation.
- **Actual Result**: Paginated 50 items in $< 10\text{ms}$; total count and pages computed accurately.
- **Fix Applied**: Partial B-Tree indexing on `(queueId, status, nextRunAt)`.

---

## 3. Test Suite Execution Summary

- **Total Test Files**: 19
- **Total Tests Executed**: 123
- **Passed**: 123 (100% Success Rate)
- **Failed**: 0
- **Duration**: ~17s
