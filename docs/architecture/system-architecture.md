# Distributed Job Scheduler: System Architecture

## 1. High-Level System Topology

The Distributed Job Scheduler is engineered as a decoupled, multi-tenant distributed orchestration platform. The primary database (PostgreSQL 16) serves as the high-performance, ACID-compliant coordination medium, eliminating the operational complexity and split-brain failure modes of external cache clusters (e.g., Redis).

```mermaid
flowchart TD
    subgraph Clients["Clients & Operations"]
        Browser["Web Browser / Client Applications"]
        CLI["API Clients / cURL / CLI"]
    end

    subgraph Frontend["Frontend Layer"]
        ReactApp["React 18 + Vite Operations Dashboard<br/>(Tailwind CSS + Lucide Icons)"]
    end

    subgraph APICluster["Stateless API Cluster (Port 4000)"]
        APINode1["API Instance 1<br/>(Express + Helmet + CORS + Rate Limiter)"]
        APINode2["API Instance 2<br/>(Stateless JWT + RBAC Guards)"]
        WSBroadcaster["WebSocket Telemetry Server<br/>(/ws Broadcaster)"]
    end

    subgraph Database["Primary Data & Lock Store"]
        Postgres[("PostgreSQL 16 Engine<br/>• Row-Level Locking (SKIP LOCKED)<br/>• Advisory Distributed Locks<br/>• Composite B-Tree Indexes<br/>• Zero-Loss DLQ Store")]
    end

    subgraph SchedulerCluster["Cron & Promotion Engine"]
        Scheduler1["Scheduler Instance 1<br/>(Promotes Due Delayed Jobs)"]
        Scheduler2["Scheduler Instance 2<br/>(Advisory Lock Leader Election)"]
    end

    subgraph WorkerFleet["Distributed Worker Fleet"]
        Worker1["Worker Daemon Node 1<br/>(Process ID: 10452 | Concurrency: 10)"]
        Worker2["Worker Daemon Node 2<br/>(Process ID: 10453 | Concurrency: 10)"]
        WorkerN["Worker Daemon Node N<br/>(Process ID: 1045N | Concurrency: 10)"]
        Reaper["Stale Worker Reaper Daemon<br/>(30s Dead Node Job Recovery)"]
    end

    Browser --> ReactApp
    ReactApp --> APINode1
    CLI --> APINode2

    ReactApp <-->|Real-Time WS Push| WSBroadcaster
    APINode1 --> Postgres
    APINode2 --> Postgres

    Scheduler1 -->|Advisory Lock & Cron Promotion| Postgres
    Scheduler2 -.->|Skipped (Lock Held)| Postgres

    Worker1 -->|Atomic CTE Job Claim & Heartbeat| Postgres
    Worker2 -->|Atomic CTE Job Claim & Heartbeat| Postgres
    WorkerN -->|Atomic CTE Job Claim & Heartbeat| Postgres
    Reaper -->|Detect Stale Nodes & Reset Jobs| Postgres
```

---

## 2. Core Subsystems & Operational Workflows

### 2.1 Authentication & Multi-Tenant Authorization Pipeline
Every API interaction verifies cryptographic authenticity and enforces tenant isolation.

```mermaid
sequenceDiagram
    autonumber
    actor Client as User / Dashboard
    participant API as API Gateway / Auth Middleware
    participant RBAC as Server-Side RBAC Guard
    participant DB as PostgreSQL Store

    Client->>API: HTTP Request + Bearer JWT Token
    API->>API: Verify JWT Signature (HMAC-SHA256) & Expiration
    alt Invalid / Expired Token
        API-->>Client: 401 Unauthorized
    else Valid Token
        API->>RBAC: Evaluate Role Permissions (ADMIN / PM / DEV / VIEWER)
        alt Insufficient Role for Mutation (e.g. VIEWER POST /jobs)
            RBAC-->>Client: 403 Forbidden
        else Authorized Role
            RBAC->>DB: Query OrganizationMember (IDOR Protection)
            alt User not in Target Organization
                DB-->>API: No membership record
                API-->>Client: 404 Not Found (Masks resource existence)
            else Member Verified
                DB-->>API: Membership confirmed
                API->>DB: Execute Business Operation
                DB-->>API: Return Result
                API-->>Client: 200/201 JSON Success Response
            end
        end
    end
```

---

### 2.2 Atomic Job Claiming Pipeline (`SELECT ... FOR UPDATE SKIP LOCKED`)
Multiple worker daemons concurrently query the database without lock contention, duplicate claims, or race conditions.

```mermaid
sequenceDiagram
    autonumber
    participant Worker1 as Worker Daemon 1
    participant Worker2 as Worker Daemon 2
    participant DB as PostgreSQL Engine

    par Concurrent Claim Initiation
        Worker1->>DB: Execute Atomic Claim CTE (workerId=1, queueId=Q)
    and
        Worker2->>DB: Execute Atomic Claim CTE (workerId=2, queueId=Q)
    end

    critical Database Row Locking
        DB->>DB: 1. Calculate active running count for queue Q
        DB->>DB: 2. Filter queues where isPaused = false AND active_count < concurrencyLimit
        DB->>DB: 3. Select eligible job with highest priority AND nextRunAt <= NOW()
        DB->>DB: 4. Lock row using FOR UPDATE SKIP LOCKED
        DB->>DB: 5. Atomically mutate status='CLAIMED', claimedByWorkerId=worker1, version+=1
    end

    DB-->>Worker1: Returns Locked Job DTO (Assigned to Worker 1)
    DB-->>Worker2: Returns NULL (Row locked; skips to next candidate)

    Worker1->>Worker1: Spawn async JobExecutor in Node.js event loop
    Worker2->>Worker2: Trigger adaptive polling backoff (0ms -> 1000ms)
```

---

### 2.3 Mathematical Retry Engine & Zero-Loss Dead Letter Queue (DLQ)
When a task encounters transient or permanent errors, the engine evaluates mathematical backoff policies or routes the job to the Dead Letter Queue.

```mermaid
flowchart TD
    StartExecution["Worker Executes Job Handler"] --> TryTask{"Execution Succeeded?"}

    TryTask -- "Yes (200 OK)" --> CompleteJob["Record Execution Duration<br/>Set Job status = 'COMPLETED'<br/>Unblock Dependent Child Jobs (DAG)"]

    TryTask -- "No (Exception / Timeout)" --> CheckAttempts{"attemptNumber < maxAttempts?"}

    CheckAttempts -- "Yes (Attempts Remain)" --> ComputeDelay["Compute Backoff Delay<br/>• FIXED: d = initialDelay<br/>• LINEAR: d = initialDelay * attempt<br/>• EXPONENTIAL: d = initialDelay * 2^(attempt-1)<br/>• Apply Optional Full Jitter"]
    ComputeDelay --> ScheduleRetry["Create JobRetry Record<br/>Set Job status = 'RETRY_WAITING'<br/>Set nextRunAt = NOW() + delay"]

    CheckAttempts -- "No (Exhausted)" --> MoveToDLQ["Create DeadLetterJob Record (Error Trace Snapshot)<br/>Set Job status = 'DEAD_LETTER'<br/>Cascade Failure to Child Jobs (DEPENDENCY_FAILED)"]

    MoveToDLQ --> DLQTriage{"Human Triage via Dashboard"}
    DLQTriage -- "Replay Job" --> Requeue["POST /api/dead-letter/:id/retry<br/>Set status = 'QUEUED'<br/>Set isResolved = true"]
    DLQTriage -- "Dismiss / Resolve" --> Resolve["POST /api/dead-letter/:id/resolve<br/>Record resolutionNotes<br/>Set isResolved = true"]
```

---

### 2.4 Worker Lifecycle, Heartbeat & Stale Node Recovery
Worker nodes emit periodic heartbeats. If a node crashes, the `StaleWorkerReaper` detects the outage and recovers all abandoned tasks.

```mermaid
sequenceDiagram
    autonumber
    participant W as Worker Node (Daemon)
    participant DB as PostgreSQL Store
    participant Reaper as StaleWorkerReaper (Background)

    W->>DB: Upsert Worker Record (status='ACTIVE', concurrencyLimit=10)
    loop Every 5 Seconds
        W->>DB: Send Heartbeat (CPU %, Memory Bytes, activeJobsCount)
    end

    Note over W: Worker Node Crashes / Network Severed (No Heartbeats)

    loop Every 10 Seconds
        Reaper->>DB: Query Workers where status='ACTIVE' AND lastHeartbeatAt < NOW() - 30s
        DB-->>Reaper: Returns ['dead-worker-node-1']
        Reaper->>DB: 1. Update Worker status='DEAD'
        Reaper->>DB: 2. Recover abandoned jobs where claimedByWorkerId IN ('dead-worker-node-1')<br/>AND status IN ('CLAIMED', 'RUNNING') -> Set status='QUEUED'
    end

    Note over DB: Recovered jobs immediately become available for other healthy workers to claim
```

---

### 2.5 Distributed Cron Scheduler & Single-Leader Advisory Locking
Multiple scheduler instances coordinate using PostgreSQL advisory locks without external consensus tools (e.g. ZooKeeper, Redis/Redlock).

```mermaid
sequenceDiagram
    autonumber
    participant S1 as Scheduler Instance 1
    participant S2 as Scheduler Instance 2
    participant DB as PostgreSQL Engine

    par Concurrent Cron Sweep
        S1->>DB: SELECT pg_try_advisory_lock(hashtext('cron-scheduler-lock'))
    and
        S2->>DB: SELECT pg_try_advisory_lock(hashtext('cron-scheduler-lock'))
    end

    DB-->>S1: Returns true (Lock Acquired - Elected Leader)
    DB-->>S2: Returns false (Lock Busy - Standby Mode)

    S1->>DB: 1. Promote due delayed jobs (status='SCHEDULED' AND nextRunAt <= NOW() -> 'QUEUED')
    S1->>DB: 2. Query due ScheduledJob recurring records
    S1->>DB: 3. Create concrete Job instances with deterministic idempotencyKey
    S1->>DB: 4. Advance nextRunAt to next cron interval (e.g. using cron-parser)
    S1->>DB: SELECT pg_advisory_unlock(hashtext('cron-scheduler-lock'))
    DB-->>S1: Lock Released
```

---

### 2.6 Real-Time Telemetry & Observability Pipeline

```mermaid
flowchart LR
    subgraph Events["Distributed Lifecycle Events"]
        JobEvent["Job Transition<br/>(QUEUED -> RUNNING -> COMPLETED)"]
        WorkerEvent["Worker Heartbeat<br/>(CPU, RAM, Active Count)"]
        QueueEvent["Queue Depth Update<br/>(Backlog Size, Throughput)"]
    end

    subgraph API["API Event Broadcaster"]
        WS["WebSocket Server (/ws)<br/>WebSocketBroadcaster"]
    end

    subgraph UI["React Operations Dashboard"]
        LiveFeed["Live Real-Time Telemetry Feed"]
        MetricsGraph["Throughput & Latency P95 Charts"]
        StatusTicker["Node Health Ticker"]
    end

    JobEvent --> WS
    WorkerEvent --> WS
    QueueEvent --> WS

    WS -->|JSON Broadcast: JOB_STATUS_CHANGED| LiveFeed
    WS -->|JSON Broadcast: WORKER_HEARTBEAT| StatusTicker
    WS -->|JSON Broadcast: QUEUE_METRICS_UPDATED| MetricsGraph
```
