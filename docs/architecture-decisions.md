# Architecture Decision Records (ADR) Compendium

This compendium documents the 15 fundamental engineering decisions governing the design, concurrency semantics, consistency guarantees, and failure modes of the Distributed Job Scheduler.

---

## Index of Architecture Decision Records

1. [ADR-001: Why PostgreSQL as the Primary Database](#adr-001-why-postgresql-as-the-primary-database)
2. [ADR-002: Why Prisma as the Data Access Layer](#adr-002-why-prisma-as-the-data-access-layer)
3. [ADR-003: Why Separate API Gateway and Worker Services](#adr-003-why-separate-api-gateway-and-worker-services)
4. [ADR-004: Why SELECT ... FOR UPDATE SKIP LOCKED](#adr-004-why-select--for-update-skip-locked)
5. [ADR-005: Why Database-Backed Queues over External Message Brokers](#adr-005-why-database-backed-queues-over-external-message-brokers)
6. [ADR-006: Why JWT Authentication for API Security](#adr-006-why-jwt-authentication-for-api-security)
7. [ADR-007: Why Idempotency Keys for Ingestion Deduplication](#adr-007-why-idempotency-keys-for-ingestion-deduplication)
8. [ADR-008: Why Mathematical Backoff Strategies for Job Retries](#adr-008-why-mathematical-backoff-strategies-for-job-retries)
9. [ADR-009: Why Dead Letter Queue (DLQ) Triage](#adr-009-why-dead-letter-queue-dlq-triage)
10. [ADR-010: Why Hybrid WebSockets with Throttled Polling Fallback](#adr-010-why-hybrid-websockets-with-throttled-polling-fallback)
11. [ADR-011: Why PostgreSQL ACID Transactions](#adr-011-why-postgresql-acid-transactions)
12. [ADR-012: Why Not Redis as the Primary Job Store](#adr-012-why-not-redis-as-the-primary-job-store)
13. [ADR-013: How Queue Concurrency Limits Work](#adr-013-how-queue-concurrency-limits-work)
14. [ADR-014: How Worker Failure Recovery Works](#adr-014-how-worker-failure-recovery-works)
15. [ADR-015: How Scheduler Duplication is Prevented](#adr-015-how-scheduler-duplication-is-prevented)

---

### ADR-001: Why PostgreSQL as the Primary Database
- **Context**: The scheduler requires durable job persistence, atomic row-level locks, multi-tenant relational schemas, and sub-millisecond query execution.
- **Problem**: Need a single primary datastore capable of handling both relational application state (Users, Orgs, Projects, Queues) and high-throughput transactional queue state without dual-write consistency hazards.
- **Options Considered**:
  1. *MongoDB*: Document model; lacks native `SKIP LOCKED` semantics and ACID transactions across collections are expensive.
  2. *MySQL / MariaDB*: Has `SKIP LOCKED`, but inferior JSON querying and advisory locking features compared to PostgreSQL.
  3. *PostgreSQL 16*: Mature ACID guarantees, first-class `SKIP LOCKED`, JSONB querying, session advisory locks, and robust indexing.
- **Chosen Approach**: PostgreSQL 16.
- **Why Selected**: PostgreSQL provides rock-solid ACID transactions, native row-level concurrency primitives (`SKIP LOCKED`), advisory locks for distributed leader election, and exceptional reliability.
- **Trade-offs**: Requires disciplined index management and connection pooling (PgBouncer) under high connection counts.
- **Failure Modes**: Database instance crash. Mitigated via WAL archiving, automated failover replicas, and retry reconnection boundaries.

---

### ADR-002: Why Prisma as the Data Access Layer
- **Context**: The backend consists of TypeScript microservices (API, Worker, Scheduler, CLI) sharing data models.
- **Problem**: Raw SQL strings across services lead to runtime type mismatches, schema drift, and migration overhead.
- **Options Considered**:
  1. *TypeORM*: Decorator-heavy; fragile migrations and weak TypeScript inference.
  2. *Drizzle ORM*: Lightweight SQL builder; good performance, but less mature schema migration ecosystem for large relational graphs.
  3. *Prisma ORM*: Declarative schema DSL, automated migrations, end-to-end type safety, and raw SQL template literal support (`Prisma.sql`).
- **Chosen Approach**: Prisma ORM with raw SQL escape hatches for performance-critical atomic CTE claiming queries.
- **Why Selected**: Enables 100% type safety across models, simplifies migrations, and allows raw parameterized SQL where sub-millisecond CTE locking is mandatory.
- **Trade-offs**: Slight query builder abstraction overhead for complex aggregations (resolved by using raw SQL CTEs where needed).
- **Failure Modes**: Connection pool exhaustion under misconfigured worker counts. Mitigated by tuned pool size settings (`connection_limit=20`).

---

### ADR-003: Why Separate API Gateway and Worker Services
- **Context**: The system handles two fundamentally different workloads: latency-sensitive HTTP API requests ($< 50\text{ms}$) and compute-heavy/long-running job executions ($100\text{ms} \to 30\text{min}$).
- **Problem**: Running worker loops in the same Node.js process as the Express HTTP server leads to CPU event-loop starvation, delayed health pings, dropped HTTP connections, and inability to scale worker instances independently.
- **Options Considered**:
  1. *Monolithic Single Process*: Simple to run locally, but worker CPU spikes cause HTTP 504 gateway timeouts.
  2. *Decoupled Multi-Service Architecture*: Independent `@scheduler/api` and `@scheduler/worker` packages sharing `@scheduler/database` and `@scheduler/shared`.
- **Chosen Approach**: Decoupled Multi-Service Architecture.
- **Why Selected**: Allows horizontal scaling of the worker fleet based on queue backlog depth without scaling the API cluster, and guarantees responsive HTTP latency.
- **Trade-offs**: Requires managing multiple runtime processes during local development and deployment.
- **Failure Modes**: Worker node crash does not impact API availability; API restart does not abort in-flight worker executions.

---

### ADR-004: Why SELECT ... FOR UPDATE SKIP LOCKED
- **Context**: Distributed workers must poll and claim eligible jobs from shared database queues without double-processing.
- **Problem**: Standard `SELECT ... FOR UPDATE` locks rows sequentially, causing worker threads to block and queue behind each other, destroying throughput.
- **Options Considered**:
  1. *Optimistic Locking with Version Increment*: Worker reads candidate, attempts `UPDATE ... WHERE version = v`. Under high worker counts ($N \ge 10$), $90\%$ of update attempts conflict and fail, creating massive CPU churn.
  2. *Pessimistic `SELECT ... FOR UPDATE`*: Causes workers to block waiting on adjacent locks.
  3. *`SELECT ... FOR UPDATE SKIP LOCKED`*: Instructs PostgreSQL to skip rows currently locked by other transactions and immediately lock the next available candidate.
- **Chosen Approach**: `SELECT ... FOR UPDATE SKIP LOCKED` inside an atomic single-statement CTE.
- **Why Selected**: Provides lock-free worker concurrency: workers claim distinct rows simultaneously in $< 1\text{ms}$ with zero lock contention and zero retries.
- **Trade-offs**: Requires PostgreSQL 9.5+ and composite indexing on `(status, nextRunAt, priority, queueId)`.
- **Failure Modes**: Worker crashes while holding transaction lock. Handled by transaction rollback (job stays `QUEUED`) or `StaleWorkerReaper` for committed claims.

---

### ADR-005: Why Database-Backed Queues over External Message Brokers
- **Context**: Orchestrating multi-tenant jobs with parent-child DAG dependencies, retry schedules, paused queues, and complex filtering.
- **Problem**: Introducing external brokers (RabbitMQ, Kafka, SQS) adds dual-write failure modes, distributed transaction coordination problems (2PC), and weak queryability.
- **Options Considered**:
  1. *RabbitMQ / SQS*: High throughput for pure FIFO streams, but cannot query job history, cannot easily cancel scheduled jobs, and cannot atomically enforce multi-tenant project isolation in DB.
  2. *PostgreSQL Database-Backed Queue*: Single ACID data store for both relational entities and queue state.
- **Chosen Approach**: PostgreSQL Database-Backed Queue.
- **Why Selected**: Enables transactional job creation (e.g. creating a Project, Queue, and 100 Initial Jobs in one atomic transaction with zero dual-write risk), and full SQL queryability.
- **Trade-offs**: Lower theoretical ceiling than Kafka ($20\text{k}$ jobs/sec vs $500\text{k}$ msgs/sec), which is more than sufficient for transactional job scheduling.
- **Failure Modes**: Database disk saturation under millions of completed jobs. Mitigated by archival jobs and partitioning.

---

### ADR-006: Why JWT Authentication for API Security
- **Context**: Multi-tenant REST API serving operations dashboards, CLI tools, and automated webhook triggers.
- **Problem**: Need secure, stateless authentication that avoids centralized session store lookups on every request.
- **Options Considered**:
  1. *Stateful Server-Side Sessions (Redis/DB)*: Requires database/cache lookup on every single API request ($+2\text{--}5\text{ms}$ latency).
  2. *Stateless Signed JWT*: Cryptographically signed payload carrying user ID, organization ID, and role.
- **Chosen Approach**: Stateless HMAC-SHA256 JWT tokens.
- **Why Selected**: Zero database overhead during token verification, standard Bearer header integration, immune to CSRF cookie exploits, and seamless horizontal API scaling.
- **Trade-offs**: Token cannot be instantly revoked before expiry without maintaining a token blacklist.
- **Failure Modes**: Compromised secret key. Mitigated by high-entropy 32-character secrets (`JWT_SECRET`) and short expiration windows.

---

### ADR-007: Why Idempotency Keys for Ingestion Deduplication
- **Context**: API clients and microservices submit jobs over unreliable network connections where timeouts and retries occur.
- **Problem**: Client sends `POST /jobs`, network drops response, client retries, resulting in duplicate job execution (e.g. double charging a customer).
- **Options Considered**:
  1. *Application-Level Check (SELECT then INSERT)*: Prone to race conditions when duplicate requests arrive concurrently.
  2. *Database Unique Constraint*: Composite unique index on `(projectId, queueId, idempotencyKey)`.
- **Chosen Approach**: Database Unique Constraint with upsert/duplicate-catch logic in `JobService`.
- **Why Selected**: Relies on PostgreSQL unique constraints to provide atomic deduplication regardless of concurrency level.
- **Trade-offs**: Consumes index storage per queue.
- **Failure Modes**: Duplicate request arrives with different payload. API rejects with HTTP 409 Conflict.

---

### ADR-008: Why Mathematical Backoff Strategies for Job Retries
- **Context**: Jobs fail due to transient network blips, database locks, or third-party rate limits.
- **Problem**: Retrying immediately or with fixed intervals causes the "thundering herd" problem, overwhelming recovering downstream services.
- **Options Considered**:
  1. *Immediate Retry*: Crushes struggling downstream services.
  2. *Fixed Delay*: Simple, but synchronizes retries into burst spikes.
  3. *Configurable Mathematical Backoff (Fixed, Linear, Exponential + Full Jitter)*: Dynamically calculates delay based on attempt number and adds randomized jitter.
- **Chosen Approach**: Mathematical Backoff with Exponential, Linear, and Fixed strategies + Full Jitter.
- **Why Selected**: Exponential backoff with jitter spreads retry attempts across the time continuum, allowing downstream services to recover gracefully.
- **Trade-offs**: Exponential growth can lead to long delays if not capped (mitigated by `maxDelayMs` ceiling).
- **Failure Modes**: Arithmetic overflow on extreme attempt counts. Mitigated by clamping $2^{\min(\text{attempt}, 16)}$ and capping at `maxDelayMs`.

---

### ADR-009: Why Dead Letter Queue (DLQ) Triage
- **Context**: Permanent failure occurs when a job exhausts all retry attempts or encounters fatal validation errors.
- **Problem**: Continuously retrying broken jobs wastes worker CPU cycles, pollutes queues, and starves valid jobs. Dropping failed jobs causes silent data loss.
- **Options Considered**:
  1. *Drop on Failure*: Silent data loss; unrecoverable for financial transactions.
  2. *Infinite Retries*: Causes queue head-of-line blocking and CPU waste.
  3. *Dead Letter Queue Isolation*: Move exhausted jobs to `DEAD_LETTER` status, snapshot error trace, and preserve state for human triage.
- **Chosen Approach**: Dead Letter Queue Isolation with Replay & Resolution APIs.
- **Why Selected**: Zero data loss, full operational visibility, and ability to replay fixed tasks back into the active pipeline.
- **Trade-offs**: Requires storage for DLQ snapshots and operator triage.
- **Failure Modes**: DLQ backlog accumulation. Mitigated by DLQ count metrics and dashboard alerts.

---

### ADR-010: Why Hybrid WebSockets with Throttled Polling Fallback
- **Context**: Operations dashboard requires real-time updates for job state changes, worker heartbeats, and queue backlog graphs.
- **Problem**: Continuous HTTP polling (1s interval) by multiple browser tabs creates high HTTP header overhead and server load. Pure WebSockets can fail behind restrictive corporate proxies.
- **Options Considered**:
  1. *Pure HTTP Polling (1s)*: Excessive query load and bandwidth waste.
  2. *Pure WebSockets*: Risk of connection dropouts on mobile/firewalls.
  3. *Hybrid WebSockets with Throttled Polling Fallback*: WebSockets for instant push; throttled 5s polling fallback if socket disconnects.
- **Chosen Approach**: Hybrid WebSockets with Fallback Polling.
- **Why Selected**: Delivers instantaneous sub-50ms UI updates during normal operation, while providing guaranteed fallback resilience.
- **Trade-offs**: Requires managing WebSocket lifecycle and connection pool in API server.
- **Failure Modes**: Socket disconnection. Handled by automated client-side reconnect with exponential backoff.

---

### ADR-011: Why PostgreSQL ACID Transactions
- **Context**: State transitions (e.g. claiming a job, recording execution attempts, unblocking DAG child tasks, routing to DLQ) involve multiple table mutations.
- **Problem**: Partial database writes during worker crashes create orphaned states (e.g. execution recorded but job status left in `RUNNING`).
- **Options Considered**:
  1. *Non-Transactional Sequential Writes*: Prone to inconsistent states upon crash.
  2. *Prisma Interactive ACID Transactions*: Multi-statement atomic transactions committing all mutations together.
- **Chosen Approach**: Micro-Transactions strictly scoped to database mutations ($< 2\text{ms}$).
- **Why Selected**: Guarantees atomic consistency across `Job`, `JobExecution`, `JobRetry`, and `DeadLetterJob` tables.
- **Trade-offs**: Long transactions hold row locks. Enforced rule: **No network I/O inside database transactions**.
- **Failure Modes**: Transaction deadlock. Mitigated by consistent lock acquisition order and short lock duration.

---

### ADR-012: Why Not Redis as the Primary Job Store
- **Context**: Redis is commonly used for lightweight job queues (e.g. BullMQ, Celery).
- **Problem**: Evaluating whether Redis should serve as the primary job repository.
- **Options Considered**:
  1. *Redis as Primary Store*: Extremely fast in-memory, but prone to data loss during failovers, limited relational querying, lacks native multi-tenant joins, and memory-constrained ($O(N)$ RAM cost).
  2. *PostgreSQL as Primary Store*: Full persistence, ACID guarantees, rich SQL filtering, and zero split-brain risk.
- **Chosen Approach**: PostgreSQL as the single primary store; Redis excluded.
- **Why Selected**: Eliminates dual-write synchronization bugs, reduces infrastructure operational overhead, and PostgreSQL with `SKIP LOCKED` achieves $> 10,000$ claims/sec.
- **Trade-offs**: Slightly higher latency than RAM-only reads ($1\text{ms}$ vs $0.2\text{ms}$), which is negligible for distributed job processing.
- **Failure Modes**: Split-brain and uncommitted asynchronous Redis replication loss eliminated completely.

---

### ADR-013: How Queue Concurrency Limits Work
- **Context**: Different queues represent different downstream rate limits (e.g. Stripe allows 20 concurrent connections; an internal PDF generator allows 2).
- **Problem**: Workers must not claim jobs from a queue if that queue's active job count has reached its `concurrencyLimit`.
- **Options Considered**:
  1. *In-Memory Counter in Workers*: Fails in distributed multi-worker environments (workers cannot see each other's memory).
  2. *Distributed Semaphore (Redis)*: Extra infrastructure and sync complexity.
  3. *Atomic Subquery in Claim CTE*: The single SQL claiming CTE evaluates `active_running_jobs < queue.concurrencyLimit` before selecting the job candidate.
- **Chosen Approach**: Atomic Subquery in Single-Statement Claim CTE.
- **Why Selected**: Guaranteed atomic enforcement across any number of distributed worker instances with zero coordination service needed.
- **Trade-offs**: Requires index on `(queueId, status)` to ensure sub-millisecond count aggregation.
- **Failure Modes**: Stale active jobs artificially blocking concurrency. Handled by `StaleWorkerReaper` resetting dead jobs within 30s.

---

### ADR-014: How Worker Failure Recovery Works
- **Context**: Worker processes can crash due to OOM errors, host reboots, or network disconnections while executing tasks.
- **Problem**: In-flight jobs claimed by crashed workers remain stuck in `RUNNING` or `CLAIMED` forever if not actively recovered.
- **Options Considered**:
  1. *Client Heartbeat Timeout*: Workers write heartbeat timestamps; a reaper process reclaims stale nodes.
  2. *TCP Keepalive*: Fragile across containerized overlay networks.
- **Chosen Approach**: Distributed Heartbeat + `StaleWorkerReaper` Daemon.
- **Why Selected**: Workers write periodic heartbeats (`lastHeartbeatAt = NOW()`) every 5s. The reaper runs every 10s; if `lastHeartbeatAt < NOW() - 30s`, the worker is marked `DEAD` and all its uncommitted jobs are reset to `QUEUED`.
- **Trade-offs**: Recovery latency of up to 30 seconds after a sudden ungraceful crash.
- **Failure Modes**: Network partition causing temporary heartbeat delay. Solved by optimistic version checks preventing dead workers from committing late results.

---

### ADR-015: How Scheduler Duplication is Prevented
- **Context**: Multiple scheduler instances run concurrently for high availability.
- **Problem**: If two scheduler instances evaluate cron expressions simultaneously, they might both create duplicate concrete jobs for the same cron interval.
- **Options Considered**:
  1. *Active-Passive Deployment with ZooKeeper*: Heavy operational complexity.
  2. *PostgreSQL Advisory Locking (`pg_try_advisory_lock`)*: Scheduler instances attempt non-blocking session advisory lock acquisition before executing cron sweeps.
- **Chosen Approach**: PostgreSQL Advisory Locking + Deterministic Idempotency Keys.
- **Why Selected**: `pg_try_advisory_lock` guarantees exactly one scheduler instance executes the cron sweep at any given second. Furthermore, scheduled jobs generate deterministic idempotency keys (`cron_{scheduleId}_{timestamp}`), providing defense-in-depth against duplicate inserts.
- **Trade-offs**: If the leader scheduler crashes, standby scheduler acquires lock on the next second tick.
- **Failure Modes**: Scheduler process aborts mid-sweep. PostgreSQL automatically releases session advisory locks when the connection closes.
