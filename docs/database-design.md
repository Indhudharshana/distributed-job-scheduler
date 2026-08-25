# Production-Quality PostgreSQL Database Design & Architecture

## 1. Executive Overview & Design Goals

The **Distributed Job Scheduler** database is architected to serve as the single, authoritative, high-throughput Source of Truth (SSoT) for all job lifecycles, execution telemetry, retry scheduling, worker cluster coordination, and Dead Letter Queue management.

### Core Objectives:
1. **Zero Contention & High Concurrency**: Eliminate lock contention and deadlocks across parallel worker fleets using PostgreSQL's row-level locking (`SELECT ... FOR UPDATE SKIP LOCKED`).
2. **ACID Transactional Guarantees**: Prevent double executions, lost updates, and orphaned jobs through strict transaction boundaries and optimistic locking counters (`version`).
3. **Auditability & Observability**: Complete relational traceability from Organization $\to$ Project $\to$ Queue $\to$ Job $\to$ Execution Attempts $\to$ Structured Logs $\to$ Retry Decisions / Dead Letter Entries.
4. **Third Normal Form (3NF) Normalization**: Elimination of duplicated derived data while maintaining high query performance through purpose-built multi-column indexes.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    User ||--o{ OrganizationMember : "belongs to"
    Organization ||--o{ OrganizationMember : "has"
    Organization ||--o{ Project : "owns"
    Project ||--o{ Queue : "configures"
    Project ||--o{ RetryPolicy : "defines"
    Project ||--o{ ScheduledJob : "defines"
    Project ||--o{ JobBatch : "groups"
    Project ||--o{ Job : "contains"
    Queue ||--o{ Job : "queues"
    Queue ||--o{ ScheduledJob : "triggers into"
    Queue ||--o{ DeadLetterJob : "holds failed"
    Queue }o--|| RetryPolicy : "applies default"
    Job ||--o{ JobExecution : "records attempts"
    Job ||--o{ JobRetry : "records retry history"
    Job ||--o{ JobLog : "generates logs"
    Job ||--o| DeadLetterJob : "routes to when exhausted"
    Job ||--o| Job : "parent-child dependency"
    JobBatch ||--o{ Job : "batches"
    Worker ||--o{ WorkerHeartbeat : "emits telemetry"
    Worker ||--o{ JobExecution : "executes"
    Worker ||--o{ Job : "claims"
    User ||--o| DeadLetterJob : "resolves"
```

---

## 3. Schema Architecture & Table Specifications

### 3.1 Tenancy & Access Control

#### `User`
- **Purpose**: Identity and authentication for platform engineers and administrators.
- **Primary Key**: `id` (`UUID` - globally unique, non-sequential).
- **Columns**: `email` (unique index), `passwordHash` (bcrypt), `fullName`, `role` (`ADMIN`, `MEMBER`, `VIEWER`), `createdAt`, `updatedAt`.
- **Indexes**: `@@index([email])` for fast login lookup.

#### `Organization`
- **Purpose**: Top-level tenant grouping teams, projects, and billing boundaries.
- **Primary Key**: `id` (`UUID`).
- **Columns**: `name`, `slug` (unique URI slug), `createdAt`, `updatedAt`.
- **Indexes**: `@@index([slug])`.

#### `OrganizationMember`
- **Purpose**: Role-based access mapping users to organizations.
- **Constraints**: `@@unique([organizationId, userId])` prevents duplicate memberships.
- **Cascading**: `onDelete: Cascade` on both `Organization` and `User`.

#### `Project`
- **Purpose**: Logical sandbox owning queues, jobs, worker pools, and API keys.
- **Constraints**: `@@unique([organizationId, slug])` scopes slugs per organization; `apiKeyHash` (unique nullable).
- **Indexes**: `@@index([organizationId, createdAt])`.

---

### 3.2 Queue Configuration & Policies

#### `RetryPolicy`
- **Purpose**: Encapsulates mathematical backoff algorithms and attempt ceilings.
- **Columns**:
  - `strategy`: PostgreSQL Enum (`FIXED`, `LINEAR`, `EXPONENTIAL`).
  - `maxAttempts`: Maximum execution attempts before moving to DLQ (default: 3).
  - `initialDelayMs`: Base delay in milliseconds (default: 1,000ms).
  - `maxDelayMs`: Upper ceiling for exponential backoff (default: 60,000ms).
  - `backoffFactor`: Multiplier for exponential curve (default: 2.0).
  - `enableJitter`: Boolean enabling Full Jitter ($random(0, delay)$) to prevent thundering herds against downstream APIs.
- **Cascading**: `onDelete: Cascade` from `Project`.

#### `Queue`
- **Purpose**: Partitioned workload channel with independent priority, concurrency, and rate limits.
- **Columns**:
  - `priority`: Weighting factor (1–100, default 50).
  - `concurrencyLimit`: Maximum concurrent jobs allowed in flight globally across the queue.
  - `rateLimitPerMinute`: Token bucket ceiling for claim throughput.
  - `isPaused`: Circuit breaker flag halting worker job claims immediately without dropping jobs.
  - `retryPolicyId`: Foreign key to default `RetryPolicy` (`onDelete: SetNull`).
- **Indexes**: `@@unique([projectId, name])`, `@@index([projectId, isPaused])`.

---

### 3.3 Core Job State Machine & Execution History

#### `Job` (The Central Work Item)
- **Columns & Data Types**:
  - `id`: `UUID` primary key.
  - `projectId`, `queueId`: Foreign keys enforcing strict tenant partitioning (`onDelete: Cascade`).
  - `name`: Human-readable identifier.
  - `handlerType`: String identifying registered runner (`http`, `email`, `webhook`, `custom`).
  - `status`: PostgreSQL Enum (`QUEUED`, `SCHEDULED`, `CLAIMED`, `RUNNING`, `COMPLETED`, `FAILED`, `RETRY_WAITING`, `DEAD_LETTER`, `CANCELLED`, `TIMED_OUT`).
  - `priority`: Integer (1–100) inheriting or overriding queue default.
  - `payload`: `JSONB` holding typed input arguments.
  - `result`: `JSONB` holding returned output upon completion.
  - `errorDetails`: `JSONB` holding serialized error stack trace and cause upon failure.
  - `idempotencyKey`: Unique constraint scoped to `(projectId, queueId, idempotencyKey)` preventing duplicate ingestion.
  - `nextRunAt`: Timestamp indicating when the job is eligible for worker claim (`NOW()` for immediate, future date for delayed/retrying).
  - `claimedAt`, `startedAt`, `completedAt`: Exact lifecycle telemetry timestamps.
  - `attemptCount`: Integer tracking attempts executed so far.
  - `maxAttempts`: Maximum attempt ceiling.
  - `timeoutMs`: Execution timeout limit (default: 300,000ms).
  - `version`: Integer optimistic concurrency locking counter (incremented atomically on state transitions).
  - `claimedByWorkerId`: Foreign key to `Worker` (`onDelete: SetNull`).
  - `batchId`: Foreign key to `JobBatch` (`onDelete: SetNull`).
  - `scheduledJobId`: Foreign key to recurring `ScheduledJob` (`onDelete: SetNull`).
  - `parentJobId`: Self-referencing foreign key for workflow dependency (DAG) unblocking.

#### `JobExecution`
- **Purpose**: Immutable audit log of every individual execution attempt.
- **Columns**: `jobId`, `workerId`, `attemptNumber`, `status` (`RUNNING`, `COMPLETED`, `FAILED`, `TIMED_OUT`, `CANCELLED`), `startedAt`, `completedAt`, `durationMs`, `errorDetails` (`JSONB`), `memoryUsageBytes` (`BigInt`).
- **Indexes**: `@@index([jobId, attemptNumber])`, `@@index([workerId, startedAt])`.
- **Cascading**: `onDelete: Cascade` when parent `Job` is purged.

#### `JobRetry`
- **Purpose**: Telemetry recording retry backoff calculations and scheduled intervals.
- **Columns**: `jobId`, `jobExecutionId`, `attemptNumber`, `retryPolicyId`, `strategy`, `calculatedDelayMs`, `scheduledAt`, `reason`.
- **Indexes**: `@@index([jobId, attemptNumber])`, `@@index([jobExecutionId])`.

#### `JobLog`
- **Purpose**: Streaming per-execution stdout/stderr logs.
- **Primary Key**: `BigInt` auto-incrementing serial for high-throughput append performance.
- **Columns**: `jobExecutionId`, `jobId`, `workerId`, `level` (`DEBUG`, `INFO`, `WARN`, `ERROR`), `message`, `metadata` (`JSONB`), `timestamp`.
- **Indexes**: `@@index([jobId, timestamp])`, `@@index([jobExecutionId, timestamp])`.

---

### 3.4 Worker Fleet Coordination & Resilience

#### `Worker`
- **Purpose**: Live registry of active worker instances.
- **Columns**: `id` (UUID), `hostname`, `ipAddress`, `processId`, `status` (`IDLE`, `ACTIVE`, `DRAINING`, `TERMINATED`, `DEAD`), `concurrencyLimit`, `activeJobsCount`, `queuesSubscribed` (`TEXT[]`), `startedAt`, `lastHeartbeatAt`, `stoppedAt`, `systemMetadata` (`JSONB`).
- **Indexes**: `@@index([status, lastHeartbeatAt])` (Used by Reaper daemon to detect stalled workers $> 30\text{s}$).

#### `WorkerHeartbeat`
- **Purpose**: Time-series health metrics per worker node.
- **Columns**: `workerId`, `cpuUsagePercent`, `memoryUsageBytes`, `activeExecutionsCount`, `timestamp`.
- **Indexes**: `@@index([workerId, timestamp])`.

---

### 3.5 Recurring Schedules & Dead Letter Queue (DLQ)

#### `ScheduledJob` (Cron Engine)
- **Purpose**: Cron specifications that automatically generate job instances.
- **Columns**: `projectId`, `queueId`, `name`, `cronExpression`, `timezone`, `payload`, `isEnabled`, `nextRunAt`, `lastRunAt`, `totalRuns`.
- **Indexes**: `@@index([projectId, isEnabled, nextRunAt])`, `@@index([queueId, isEnabled])`.

#### `DeadLetterJob` (DLQ)
- **Purpose**: Isolated storage of unrecoverable or exhausted failed jobs for human triage and re-drive.
- **Constraints**: `@@unique([jobId])` ensures 1:1 mapping with parent job.
- **Columns**: `jobId`, `queueId`, `originalError` (`JSONB`), `attemptsCount`, `payloadSnapshot` (`JSONB`), `failedAt`, `isResolved`, `resolvedAt`, `resolvedByUserId`, `resolutionNotes`.
- **Indexes**: `@@index([queueId, isResolved])`, `@@index([jobId])`.

---

## 4. Query Performance & Index Strategy

| Query Requirement | Table | Index Definition | Access Pattern & Rationale |
| :--- | :--- | :--- | :--- |
| **Atomic Worker Claim (`SKIP LOCKED`)** | `Job` | `@@index([status, nextRunAt, priority, queueId])` | Evaluates eligible jobs (`status = 'QUEUED' AND nextRunAt <= NOW()`), orders by `priority DESC`, and locks rows instantly. |
| **Stale Worker Reaper** | `Worker` | `@@index([status, lastHeartbeatAt])` | Sweeper filters `status IN ('ACTIVE', 'DRAINING') AND lastHeartbeatAt < NOW() - 30s` in $O(\log N)$ time. |
| **Queue Depth & Backlog Count** | `Job` | `@@index([queueId, status])` | Fast aggregate counts for dashboard cards without table scanning. |
| **Idempotency Collision Check** | `Job` | `@@unique([projectId, queueId, idempotencyKey])` | Enforces at-most-once ingestion; conflicts return existing job record in $O(1)$. |
| **Execution History by Job** | `JobExecution` | `@@index([jobId, attemptNumber])` | Renders attempt timeline on Job Detail page in exact sequence. |
| **Job Execution Streaming Logs** | `JobLog` | `@@index([jobExecutionId, timestamp])` | Chronological log output query for real-time console. |
| **Cron Trigger Poller** | `ScheduledJob` | `@@index([projectId, isEnabled, nextRunAt])` | Identifies cron jobs due for triggering (`isEnabled = true AND nextRunAt <= NOW()`). |
| **DLQ Triage Filtering** | `DeadLetterJob` | `@@index([queueId, isResolved])` | Fetches unresolved dead-letter jobs for manual remediation. |

---

## 5. Concurrency & Locking Mechanics

### The Core Atomic SQL CTE
```sql
WITH eligible_jobs AS (
    SELECT j.id
    FROM "Job" j
    INNER JOIN "Queue" q ON j."queueId" = q.id
    WHERE j.status = 'QUEUED'
      AND j."nextRunAt" <= NOW()
      AND q."isPaused" = FALSE
      AND q."name" = ANY($1::text[])
      AND (
          SELECT COUNT(*)
          FROM "Job" active_j
          WHERE active_j."queueId" = q.id
            AND active_j.status IN ('CLAIMED', 'RUNNING')
      ) < q."concurrencyLimit"
    ORDER BY j.priority DESC, j."nextRunAt" ASC, j."createdAt" ASC
    LIMIT $2::int
    FOR UPDATE OF j SKIP LOCKED
)
UPDATE "Job"
SET status = 'CLAIMED',
    "claimedByWorkerId" = $3::uuid,
    "claimedAt" = NOW(),
    "updatedAt" = NOW(),
    "version" = "Job"."version" + 1
FROM eligible_jobs
WHERE "Job".id = eligible_jobs.id
RETURNING "Job".*;
```

### Concurrency Guarantees
1. **Zero Double-Execution**: `FOR UPDATE SKIP LOCKED` guarantees a row is locked by exactly one transaction. Other workers skip it with zero latency.
2. **Queue-Level Concurrency Cap**: Checked atomically within the CTE subquery.
3. **Optimistic Version Counter**: `version = version + 1` ensures that status changes from `RUNNING` $\to$ `COMPLETED` reject stale worker updates if a job was re-assigned after a crash.

---

## 6. Why PostgreSQL was Selected over Redis

1. **ACID Durability & Data Persistence**: Job states, execution attempts, and business audit logs require durable relational storage. In-memory stores like Redis risk data loss during power outages or out-of-memory restarts unless append-only files (AOF) are configured with significant performance penalties.
2. **Elimination of Dual-Write Anomalies**: Using Redis as a queue and PostgreSQL as a database requires two-phase commits or distributed transaction sagas to keep them synchronized. PostgreSQL handles both within native database transactions.
3. **Native Rich Queries & Analytics**: Complex dashboard queries (filtering jobs by status, queue, date ranges, error types, full-text log search) are natively optimized with PostgreSQL indexing without needing Elasticsearch or separate indexing pipelines.
4. **Zero-Contention `SKIP LOCKED`**: PostgreSQL 9.5+ natively provides row-level skip locking, giving queue performance comparable to dedicated brokers without extra infrastructure.
