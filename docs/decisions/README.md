# Architecture Decision Records (ADRs)

This directory houses the Architecture Decision Records (ADRs) detailing the architectural trade-offs, rationale, and failure mode analyses for the Distributed Job Scheduler.

For the full detailed document, refer to [Architecture Decision Records Compendium](../architecture-decisions.md).

---

## Decision Index

| ADR ID | Decision Title | Status | Primary Rationale |
| :--- | :--- | :---: | :--- |
| **ADR-001** | [Why PostgreSQL as Primary Store](../architecture-decisions.md#adr-001-why-postgresql-as-the-primary-database) | Accepted | ACID guarantees, native `SKIP LOCKED`, JSONB, zero dual-write bugs |
| **ADR-002** | [Why Prisma ORM](../architecture-decisions.md#adr-002-why-prisma-as-the-data-access-layer) | Accepted | End-to-end type safety, migration workflow + raw SQL template literals |
| **ADR-003** | [Why Separate API and Worker](../architecture-decisions.md#adr-003-why-separate-api-gateway-and-worker-services) | Accepted | Prevents event-loop CPU starvation; independent horizontal scaling |
| **ADR-004** | [Why SELECT ... FOR UPDATE SKIP LOCKED](../architecture-decisions.md#adr-004-why-select--for-update-skip-locked) | Accepted | Lock-free worker concurrency, zero contention retries, sub-ms claim |
| **ADR-005** | [Why Database-Backed Queues](../architecture-decisions.md#adr-005-why-database-backed-queues-over-external-message-brokers) | Accepted | Eliminates distributed transaction (2PC) dual-write hazards |
| **ADR-006** | [Why JWT Authentication](../architecture-decisions.md#adr-006-why-jwt-authentication-for-api-security) | Accepted | Stateless signature verification; no per-request database lookups |
| **ADR-007** | [Why Idempotency Keys](../architecture-decisions.md#adr-007-why-idempotency-keys-for-ingestion-deduplication) | Accepted | Exact-once ingestion semantics across client network retries |
| **ADR-008** | [Why Mathematical Retry Backoff](../architecture-decisions.md#adr-008-why-mathematical-backoff-strategies-for-job-retries) | Accepted | Prevents thundering herd using exponential backoff with full jitter |
| **ADR-009** | [Why Dead Letter Queue (DLQ)](../architecture-decisions.md#adr-009-why-dead-letter-queue-dlq-triage) | Accepted | Zero data loss on permanent errors; operator triage and replay APIs |
| **ADR-010** | [Why WebSockets + Polling Fallback](../architecture-decisions.md#adr-010-why-hybrid-websockets-with-throttled-polling-fallback) | Accepted | Sub-50ms live dashboard telemetry with resilient HTTP fallback |
| **ADR-011** | [Why PostgreSQL ACID Transactions](../architecture-decisions.md#adr-011-why-postgresql-acid-transactions) | Accepted | Micro-transactions ($< 2\text{ms}$) guarantee multi-table consistency |
| **ADR-012** | [Why Not Redis as Primary Store](../architecture-decisions.md#adr-012-why-not-redis-as-the-primary-job-store) | Accepted | Eliminates async replication data loss and split-brain failures |
| **ADR-013** | [How Concurrency Limits Work](../architecture-decisions.md#adr-013-how-queue-concurrency-limits-work) | Accepted | Atomic subquery inside single-pass claiming CTE |
| **ADR-014** | [How Worker Failure Recovery Works](../architecture-decisions.md#adr-014-how-worker-failure-recovery-works) | Accepted | Heartbeats + `StaleWorkerReaper` daemon reclaims crashed jobs in 30s |
| **ADR-015** | [How Scheduler Duplication is Prevented](../architecture-decisions.md#adr-015-how-scheduler-duplication-is-prevented) | Accepted | PostgreSQL advisory locks + deterministic cron idempotency keys |
