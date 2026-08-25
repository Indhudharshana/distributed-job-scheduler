# Architecture Decision Record (ADR): Atomic Job Claiming & Concurrency Control

## Status
**ACCEPTED & IMPLEMENTED** (Phase 6)

---

## 1. Context & Problem Statement

In a distributed job scheduler with multiple worker processes polling shared job queues, job claiming is the critical boundary where race conditions occur:

1. **Double Claiming / Split-Brain Execution**: If Worker $A$ and Worker $B$ simultaneously query for the next available job, both might read the same `QUEUED` job row before either can update its status to `CLAIMED`.
2. **Lock Contention & Deadlocks**: Naive locking (`SELECT ... FOR UPDATE`) causes all waiting workers to block synchronously on the same single row lock, degrading throughput to $O(1)$ serialized execution.
3. **Queue Concurrency Ceilings**: Concurrency limits must be enforced globally across all distributed worker nodes, rather than relying on in-memory counters localized to a single process.
4. **Queue Pausing & Circuit Breaking**: If an operator pauses a queue (`isPaused = true`), in-flight polling workers must instantly cease claiming jobs without dropping state.

---

## 2. Alternatives Considered

| Approach | Mechanism | Pros | Cons / Why Rejected |
| :--- | :--- | :--- | :--- |
| **Naive SELECT + UPDATE** | `SELECT ... WHERE status = 'QUEUED' LIMIT 1;` followed by `UPDATE ... WHERE id = ...;` | Simple to implement | **Fatal**: Severe race condition. Multiple concurrent workers read the exact same row before either updates it, causing duplicate execution. |
| **Optimistic Locking (`version = N`)** | `UPDATE Job SET version = version + 1 WHERE id = ... AND version = N;` | No pessimistic row locks | High contention under load: $N-1$ workers fail their updates and must retry in a tight spin-loop, generating high database CPU and latency spikes. |
| **Redis Distributed Lock (Redlock)** | Redis `SET resource_name my_random_value NX PX 30000` | In-memory speed | Introduces dual-source-of-truth split-brain risk between Redis and PostgreSQL, clock skew failure modes, and requires 2-phase coordination. |
| **Standard Pessimistic Lock (`FOR UPDATE`)** | `SELECT ... FOR UPDATE LIMIT 1` | Guarantees mutual exclusion | **Lock Convoy**: Worker 1 locks Job $A$. Worker 2 blocks waiting for Worker 1 to release Job $A$, even though Job $B$ is waiting in the queue and ready for processing. |
| **PostgreSQL `FOR UPDATE SKIP LOCKED` (Chosen)** | Row-level locking with non-blocking skip of locked rows | **Zero contention**, instantaneous throughput, ACID guarantees, single transactional round-trip via CTE. | Requires PostgreSQL 9.5+ (supported in PG 16). |

---

## 3. Chosen Solution: Atomic Common Table Expression (CTE) with `SELECT ... FOR UPDATE SKIP LOCKED`

We implement atomic job claiming in `JobClaimService.claimNextJob()` using a single PostgreSQL Common Table Expression (CTE):

```sql
WITH active_queue_counts AS (
  -- 1. Calculate real-time active job counts across all worker nodes
  SELECT "queueId", COUNT(*)::int AS active_count
  FROM "Job"
  WHERE "status" IN ('CLAIMED', 'RUNNING')
  GROUP BY "queueId"
),
eligible_queues AS (
  -- 2. Filter out paused queues and queues that have reached their concurrencyLimit
  SELECT q.id
  FROM "Queue" q
  LEFT JOIN active_queue_counts aqc ON q.id = aqc."queueId"
  WHERE q."isPaused" = false
    AND ($queueId IS NULL OR q.id = $queueId)
    AND COALESCE(aqc.active_count, 0) < q."concurrencyLimit"
),
selected_job AS (
  -- 3. Lock the single highest-priority eligible job, skipping any row already locked by peer workers
  SELECT j.id
  FROM "Job" j
  WHERE j."queueId" IN (SELECT id FROM eligible_queues)
    AND (
      j."status" = 'QUEUED'
      OR (j."status" IN ('SCHEDULED', 'RETRY_WAITING') AND j."nextRunAt" <= NOW())
    )
    AND j."nextRunAt" <= NOW()
  ORDER BY j."priority" DESC, j."nextRunAt" ASC, j."createdAt" ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED
)
-- 4. Atomically transition the locked job to CLAIMED and assign the worker
UPDATE "Job"
SET
  "status" = 'CLAIMED',
  "claimedByWorkerId" = $workerId,
  "claimedAt" = NOW(),
  "updatedAt" = NOW(),
  "version" = "Job"."version" + 1
WHERE "Job".id = (SELECT id FROM selected_job)
RETURNING *;
```

---

## 4. Architectural Invariants & Guarantees

1. **At-Most-Once Claim Guarantee**: A job row is locked at the PostgreSQL storage engine level (`SKIP LOCKED`). Peer workers concurrently executing the query simply skip past locked rows and immediately grab the next available job in $O(\log N)$ index time.
2. **Global Concurrency Ceiling**: The `active_queue_counts` CTE aggregates across all workers dynamically, ensuring that the total jobs in `('CLAIMED', 'RUNNING')` never exceeds `Queue.concurrencyLimit`.
3. **Strict Priority Scheduling**: Eligible jobs are selected with `ORDER BY j.priority DESC, j.nextRunAt ASC, j.createdAt ASC`.
4. **Resilience to Worker Crashes**: If a worker crashes after claiming but before completing execution, the background Stale Worker Reaper detects the heartbeat timeout ($> 30\text{s}$) and resets the job back to `QUEUED`.
5. **Zero Deadlocks**: Because `SKIP LOCKED` instructs PostgreSQL never to wait for locked rows, transactional deadlocks between concurrent workers are mathematically impossible.

---

## 5. Required Indexes

To guarantee sub-millisecond query planning times at high backlog volumes, the following compound indexes are enforced in `schema.prisma`:

- `@@index([status, nextRunAt, priority, queueId])` on `Job`
- `@@index([queueId, status])` on `Job`
- `@@index([isPaused, priority])` on `Queue`
