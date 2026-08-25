# Retry Engine & Dead Letter Queue (DLQ) Architecture

## 1. Overview & Strategy Taxonomy

When transient failures occur during distributed job processing (e.g. database deadlocks, third-party network timeouts, external rate limits), the job scheduler applies mathematical backoff algorithms to prevent retry storms and thundering herd problems.

Three retry backoff strategies are supported via `RetryCalculator`:

### 1.1 Fixed Delay (`FIXED`)
The delay between attempts remains constant:
$$\text{delay} = \text{initialDelayMs}$$

- **Use case**: Webhooks or microservice endpoints with predictable, fixed recovery windows.

### 1.2 Linear Backoff (`LINEAR`)
The delay grows linearly proportional to the attempt count:
$$\text{delay} = \min\left(\text{initialDelayMs} \times \text{attemptNumber},\; \text{maxDelayMs}\right)$$

- **Use case**: Internal background processes where load should decrease smoothly.

### 1.3 Exponential Backoff with Jitter (`EXPONENTIAL`)
The delay doubles (or scales by `backoffFactor`) exponentially on each failure:
$$\text{delay}_{\text{base}} = \min\left(\text{initialDelayMs} \times (\text{backoffFactor})^{\text{attemptNumber} - 1},\; \text{maxDelayMs}\right)$$

With Full Jitter enabled:
$$\text{delay}_{\text{final}} \sim U\left(0, \text{delay}_{\text{base}}\right)$$

- **Use case**: High-throughput distributed services to prevent synchronization peaks across concurrent workers.

---

## 2. Retry Lifecycle State Transitions

```
 ┌─────────────────┐
 │     RUNNING     │
 └────────┬────────┘
          │ (Handler Throws Error)
          ▼
 ┌─────────────────┐
 │ Check Attempts  │
 └────────┬────────┘
          │
          ├── (attempt < maxAttempts) ────▶ Calculate Backoff Delay
          │                                         │
          │                                         ▼
          │                               ┌──────────────────┐
          │                               │  RETRY_WAITING   │
          │                               └────────┬─────────┘
          │                                        │ (Timer Reached)
          │                                        ▼
          │                               ┌──────────────────┐
          │                               │      QUEUED      │
          │                               └──────────────────┘
          │
          └── (attempt >= maxAttempts) ───▶ Move to Dead Letter Queue
                                                   │
                                                   ▼
                                          ┌──────────────────┐
                                          │   DEAD_LETTER    │
                                          └────────┬─────────┘
                                                   │
                                                   ├── (POST /api/dead-letter/:id/retry) ──▶ Re-queue (QUEUED)
                                                   └── (POST /api/dead-letter/:id/resolve) ─▶ Resolved
```

---

## 3. Dead Letter Queue (DLQ) Invariants

1. **Failure Snapshot Preservation**:
   - The exact payload snapshot and full stack trace / error object are recorded in `DeadLetterJob`.
2. **Halt Automatic Retries**:
   - The job's state is set to `DEAD_LETTER` and `nextRunAt` is set to `null` so background workers will never pick it up automatically.
3. **Manual Replay & Acknowledgment**:
   - Operators can inspect the error trace via `GET /api/dead-letter/:id`.
   - **Replay**: `POST /api/dead-letter/:id/retry` resets the job to `QUEUED` with `nextRunAt = NOW()`, increments the version, and marks the DLQ entry `isResolved = true`.
   - **Dismissal**: `POST /api/dead-letter/:id/resolve` acknowledges the dead letter without re-queuing.
4. **Audit Trail**:
   - Every retry attempt and delay calculation is immutably logged to `JobRetry` and queried via `GET /api/jobs/:id/retries`.
