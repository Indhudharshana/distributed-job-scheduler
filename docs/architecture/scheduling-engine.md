# Scheduling Engine & Recurring Cron Architecture

## 1. Overview & Objectives

The Distributed Job Scheduler supports three primary time-delayed execution models:
1. **Delayed Jobs**: Executed once after a specified delay duration (e.g. 30 seconds).
2. **One-Time Scheduled Jobs**: Executed once at an exact target future timestamp (e.g. `2026-08-21T20:00:00Z`).
3. **Recurring Cron Jobs**: Defined by a standard 5-part cron syntax (e.g. `0 0 * * *`) that generates discrete execution instances on a continuous schedule.

---

## 2. Multi-Instance Safe Promotion (`SKIP LOCKED`)

In a multi-pod or multi-server deployment, multiple scheduler processes run concurrently. Without locking, multiple instances could select and promote the same scheduled job simultaneously.

### 2.1 Delayed & One-Time Job Promotion
The `SchedulerService.promoteDueScheduledJobs()` operation executes an atomic CTE:

```sql
WITH due_jobs AS (
  SELECT id
  FROM "Job"
  WHERE "status" = 'SCHEDULED'
    AND "nextRunAt" <= NOW()
  ORDER BY "nextRunAt" ASC
  LIMIT 100
  FOR UPDATE SKIP LOCKED
)
UPDATE "Job"
SET
  "status" = 'QUEUED',
  "updatedAt" = NOW(),
  "version" = "Job"."version" + 1
WHERE "Job".id IN (SELECT id FROM due_jobs)
RETURNING "Job".id;
```

- Peer instances evaluating the query skip rows currently locked by other schedulers.
- Promoted jobs immediately become available in `QUEUED` status for workers executing `JobClaimService.claimNextJob()`.

---

## 3. Recurring Cron Schedule State Machine

Recurring schedules are registered in the `ScheduledJob` table and managed by `SchedulerService.triggerDueRecurringSchedules()`:

```
 ┌──────────────────────┐
 │     ScheduledJob     │ (cronExpression, timezone, nextRunAt)
 └──────────┬───────────┘
            │
            │ (Scheduler Loop detects nextRunAt <= NOW())
            ▼
 ┌──────────────────────┐
 │  Row Lock via CTE    │ (FOR UPDATE SKIP LOCKED)
 └──────────┬───────────┘
            │
            ├── 1. Compute subsequent T_next via getNextCronExecution()
            ├── 2. Generate Idempotency Key: cron_{scheduleId}_{nextRunAt}
            ├── 3. Create child Job instance (status = QUEUED, nextRunAt = NOW())
            └── 4. Update ScheduledJob (lastRunAt = NOW(), nextRunAt = T_next, totalRuns += 1)
```

### 3.1 Idempotency Key Guarantee
Each generated child job receives a deterministic idempotency key based on its target execution slot:
$$\text{idempotencyKey} = \text{cron\_} + \text{scheduleId} + \text{\_} + \text{ISO8601}(\text{scheduledTime})$$

If an instance crashes midway or multiple nodes evaluate the cron trigger, PostgreSQL rejects duplicate creation, guaranteeing **at-most-once** schedule dispatching.

---

## 4. Failure Handling & Recovery

1. **Scheduler Crash / Restart Recovery**:
   - If all scheduler processes are offline during a scheduled event, upon restarting, `nextRunAt <= NOW()` immediately matches all missed schedules and processes them in FIFO order.
2. **Invalid Cron Expressions**:
   - If an invalid cron pattern is detected during runtime, `SchedulerService` disables the schedule (`isEnabled = false`) and logs an operational alert rather than crashing the daemon.
3. **Timezone Adjustments & Daylight Savings**:
   - Handled via `cron-parser` with full timezone awareness (e.g. `America/New_York`, `UTC`, `Asia/Kolkata`).
