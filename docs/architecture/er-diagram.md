# Database Entity-Relationship (ER) Architecture

This document details the complete relational schema, foreign key constraints, primary key strategies, and cardinality of the Distributed Job Scheduler.

---

## 1. Complete Entity-Relationship Diagram (14 Tables)

```mermaid
erDiagram
    ORGANIZATION ||--o{ ORGANIZATION_MEMBER : "has members"
    ORGANIZATION ||--o{ PROJECT : "owns projects"
    USER ||--o{ ORGANIZATION_MEMBER : "participates in"
    USER ||--o{ DEAD_LETTER_JOB : "resolves"

    PROJECT ||--o{ QUEUE : "contains queues"
    PROJECT ||--o{ JOB : "owns jobs"
    PROJECT ||--o{ SCHEDULED_JOB : "defines cron schedules"
    PROJECT ||--o{ JOB_BATCH : "tracks batches"
    PROJECT ||--o{ RETRY_POLICY : "defines policies"

    RETRY_POLICY ||--o{ QUEUE : "applies default policy"
    RETRY_POLICY ||--o{ JOB : "governs job retries"
    RETRY_POLICY ||--o{ JOB_RETRY : "records calculation"

    QUEUE ||--o{ JOB : "enqueues jobs"
    QUEUE ||--o{ SCHEDULED_JOB : "targets queue"
    QUEUE ||--o{ DEAD_LETTER_JOB : "holds DLQ entries"

    WORKER ||--o{ WORKER_HEARTBEAT : "emits heartbeats"
    WORKER ||--o{ JOB : "claims jobs"
    WORKER ||--o{ JOB_EXECUTION : "executes attempts"

    JOB_BATCH ||--o{ JOB : "groups batch items"
    SCHEDULED_JOB ||--o{ JOB : "spawns concrete jobs"
    JOB ||--o{ JOB : "parent-child DAG dependencies"

    JOB ||--o{ JOB_EXECUTION : "has execution attempts"
    JOB ||--o{ JOB_RETRY : "tracks retry history"
    JOB ||--o{ JOB_LOG : "has stream logs"
    JOB ||--|| DEAD_LETTER_JOB : "routes on exhaustion"

    JOB_EXECUTION ||--o{ JOB_LOG : "generates execution logs"
    JOB_EXECUTION ||--o{ JOB_RETRY : "triggers retry event"

    USER {
        uuid id PK "Primary Key"
        string email UK "Unique user login"
        string passwordHash "Bcrypt hashed password"
        string fullName "User display name"
        enum role "ADMIN | PROJECT_MANAGER | DEVELOPER | VIEWER"
        timestamp createdAt "Registration timestamp"
        timestamp updatedAt "Last update timestamp"
    }

    ORGANIZATION {
        uuid id PK "Primary Key"
        string name "Organization name"
        string slug UK "URL identifier"
        timestamp createdAt "Creation timestamp"
        timestamp updatedAt "Last update timestamp"
    }

    ORGANIZATION_MEMBER {
        uuid id PK "Primary Key"
        uuid organizationId FK "References ORGANIZATION(id)"
        uuid userId FK "References USER(id)"
        enum role "ADMIN | PROJECT_MANAGER | DEVELOPER | VIEWER"
        timestamp createdAt "Membership granted"
    }

    PROJECT {
        uuid id PK "Primary Key"
        uuid organizationId FK "References ORGANIZATION(id)"
        string name "Project name"
        string slug "URL slug per organization"
        string apiKeyHash UK "Hashed API authorization key"
        string description "Project description"
        timestamp createdAt "Creation timestamp"
    }

    RETRY_POLICY {
        uuid id PK "Primary Key"
        uuid projectId FK "References PROJECT(id)"
        string name "Policy identifier"
        enum strategy "FIXED | LINEAR | EXPONENTIAL"
        int maxAttempts "Maximum execution attempts"
        int initialDelayMs "Base delay in milliseconds"
        int maxDelayMs "Ceiling cap delay"
        float backoffFactor "Multiplier factor"
        boolean enableJitter "Full jitter randomized backoff"
    }

    QUEUE {
        uuid id PK "Primary Key"
        uuid projectId FK "References PROJECT(id)"
        string name "Queue identifier"
        int priority "Default priority (1-100)"
        int concurrencyLimit "Maximum concurrent running jobs"
        int rateLimitPerMinute "Max claims per minute"
        boolean isPaused "Circuit breaker pause state"
        uuid retryPolicyId FK "References RETRY_POLICY(id)"
        timestamp createdAt "Creation timestamp"
    }

    JOB {
        uuid id PK "Primary Key"
        uuid projectId FK "References PROJECT(id)"
        uuid queueId FK "References QUEUE(id)"
        string name "Job name / task title"
        string handlerType "http | email | webhook | custom"
        enum status "QUEUED | SCHEDULED | CLAIMED | RUNNING | COMPLETED | FAILED | RETRY_WAITING | DEAD_LETTER | CANCELLED"
        int priority "Execution priority (1-100)"
        json payload "Input parameters"
        json result "Execution return payload"
        json errorDetails "Failure error trace"
        string idempotencyKey "Deduplication identifier"
        timestamp nextRunAt "Scheduled execution time"
        timestamp claimedAt "Worker claim time"
        timestamp startedAt "Execution start time"
        timestamp completedAt "Execution termination time"
        int attemptCount "Completed attempt count"
        int maxAttempts "Maximum attempts allowed"
        int timeoutMs "Execution timeout ceiling"
        int version "Optimistic locking counter"
        uuid retryPolicyId FK "References RETRY_POLICY(id)"
        uuid claimedByWorkerId FK "References WORKER(id)"
        uuid batchId FK "References JOB_BATCH(id)"
        uuid scheduledJobId FK "References SCHEDULED_JOB(id)"
        uuid parentJobId FK "References JOB(id) for DAG prerequisite"
    }

    JOB_EXECUTION {
        uuid id PK "Primary Key"
        uuid jobId FK "References JOB(id)"
        uuid workerId FK "References WORKER(id)"
        int attemptNumber "Execution attempt sequence"
        enum status "RUNNING | COMPLETED | FAILED | TIMED_OUT | CANCELLED"
        timestamp startedAt "Start timestamp"
        timestamp completedAt "End timestamp"
        int durationMs "Duration in milliseconds"
        json errorDetails "Error trace"
        bigint memoryUsageBytes "Peak RSS memory bytes"
    }

    JOB_RETRY {
        uuid id PK "Primary Key"
        uuid jobId FK "References JOB(id)"
        uuid jobExecutionId FK "References JOB_EXECUTION(id)"
        int attemptNumber "Attempt that triggered retry"
        uuid retryPolicyId FK "References RETRY_POLICY(id)"
        enum strategy "FIXED | LINEAR | EXPONENTIAL"
        int calculatedDelayMs "Computed backoff delay"
        timestamp scheduledAt "Scheduled retry execution time"
        string reason "Failure cause / exception message"
    }

    JOB_LOG {
        bigint id PK "Auto-incrementing sequence"
        uuid jobId FK "References JOB(id)"
        uuid jobExecutionId FK "References JOB_EXECUTION(id)"
        uuid workerId "Worker daemon ID"
        enum level "DEBUG | INFO | WARN | ERROR"
        string message "Log text"
        json metadata "Context parameters"
        timestamp timestamp "Log emission time"
    }

    DEAD_LETTER_JOB {
        uuid id PK "Primary Key"
        uuid jobId UK,FK "References JOB(id)"
        uuid queueId FK "References QUEUE(id)"
        json originalError "Preserved error snapshot"
        int attemptsCount "Total attempts exhausted"
        json payloadSnapshot "Payload preservation"
        timestamp failedAt "DLQ transfer time"
        boolean isResolved "Triage resolution status"
        timestamp resolvedAt "Resolution time"
        uuid resolvedByUserId FK "References USER(id)"
        string resolutionNotes "Triage explanation"
    }

    WORKER {
        uuid id PK "Unique worker ID (e.g. worker-node-01)"
        string hostname "Node host / container name"
        string ipAddress "Node IP address"
        int processId "OS process identifier"
        enum status "ACTIVE | DRAINING | TERMINATED | DEAD | STALE"
        int concurrencyLimit "Node maximum concurrent jobs"
        int activeJobsCount "Current in-flight executions"
        string[] queuesSubscribed "Subscribed queue names"
        timestamp startedAt "Process start timestamp"
        timestamp lastHeartbeatAt "Latest heartbeat ping"
        timestamp stoppedAt "Graceful shutdown time"
        json systemMetadata "OS, CPU cores, Total Memory"
    }

    WORKER_HEARTBEAT {
        uuid id PK "Primary Key"
        uuid workerId FK "References WORKER(id)"
        float cpuUsagePercent "CPU load percentage"
        bigint memoryUsageBytes "Process memory bytes"
        int activeExecutionsCount "Active running jobs"
        timestamp timestamp "Heartbeat timestamp"
    }

    SCHEDULED_JOB {
        uuid id PK "Primary Key"
        uuid projectId FK "References PROJECT(id)"
        uuid queueId FK "References QUEUE(id)"
        string name "Schedule definition title"
        string cronExpression "Standard 5-part cron syntax"
        string timezone "IANA timezone identifier"
        string handlerType "Task handler type"
        json payload "Default template payload"
        boolean isEnabled "Active scheduling toggle"
        timestamp nextRunAt "Next calculated execution"
        timestamp lastRunAt "Previous triggered execution"
        int totalRuns "Lifetime execution counter"
    }

    JOB_BATCH {
        uuid id PK "Primary Key"
        uuid projectId FK "References PROJECT(id)"
        string name "Batch title"
        int totalJobs "Total items in batch"
        int pendingJobs "Unfinished jobs count"
        int runningJobs "In-flight jobs count"
        int completedJobs "Successful jobs count"
        int failedJobs "Failed jobs count"
        enum status "PENDING | PROCESSING | COMPLETED | PARTIALLY_FAILED | FAILED"
    }
```

---

## 2. Cardinality & Relational Semantics

| Parent Entity | Child Entity | Cardinality | Relational Semantics |
| :--- | :--- | :---: | :--- |
| `Organization` | `Project` | $1:N$ | An organization can possess multiple isolated projects. Deleting an organization cascades deletion to all child projects. |
| `Project` | `Queue` | $1:N$ | A project manages multiple named queues with distinct concurrency ceilings and priorities. |
| `Queue` | `Job` | $1:N$ | A queue acts as the partition boundary for job ingestion, priority queuing, and concurrency locks. |
| `Job` | `JobExecution` | $1:N$ | Every execution attempt creates a durable `JobExecution` record capturing start time, completion duration, and error trace. |
| `Job` | `JobRetry` | $1:N$ | Every failed attempt that triggers a retry schedules an audit record documenting the mathematical backoff calculation. |
| `Job` | `JobLog` | $1:N$ | Append-only execution stream logs linked directly to the parent job and execution attempt. |
| `Job` | `DeadLetterJob` | $1:1$ | When all retry attempts are exhausted, exactly one `DeadLetterJob` record is created to preserve the failure state. |
| `Worker` | `WorkerHeartbeat` | $1:N$ | Active worker daemons stream telemetry heartbeats every 5 seconds to provide node health visibility. |
| `ScheduledJob` | `Job` | $1:N$ | A recurring cron definition spawns independent concrete `Job` instances with deterministic idempotency keys. |
| `Job` | `Job` (DAG) | $1:N$ | A parent job can have multiple dependent child jobs (`parentJobId`) that wait until the parent reaches `COMPLETED`. |

---

## 3. Critical Index Design & Query Optimization

| Index Name | Table | Columns | Purpose & Query Target |
| :--- | :--- | :--- | :--- |
| `Job_status_nextRunAt_priority_queueId_idx` | `Job` | `(status, nextRunAt, priority, queueId)` | Powers atomic `SELECT ... FOR UPDATE SKIP LOCKED` claiming CTE. |
| `Job_queueId_status_idx` | `Job` | `(queueId, status)` | Powers queue concurrency limit checks and real-time backlog depth grouping. |
| `Job_projectId_queueId_idempotencyKey_key` | `Job` | `(projectId, queueId, idempotencyKey)` | Guarantees exact-once ingestion deduplication across concurrent API submissions. |
| `Worker_status_lastHeartbeatAt_idx` | `Worker` | `(status, lastHeartbeatAt)` | Enables `StaleWorkerReaper` to detect dead nodes in sub-millisecond scans. |
| `DeadLetterJob_queueId_isResolved_idx` | `DeadLetterJob` | `(queueId, isResolved)` | Fast filtering of unresolved DLQ entries in operations dashboard. |
| `ScheduledJob_projectId_isEnabled_nextRunAt_idx` | `ScheduledJob` | `(projectId, isEnabled, nextRunAt)` | High-speed cron promotion sweep identifying due schedules. |
