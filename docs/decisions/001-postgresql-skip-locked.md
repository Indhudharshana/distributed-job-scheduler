# Architecture Decision Record (ADR) 001: PostgreSQL FOR UPDATE SKIP LOCKED vs Redis for Job Scheduling

## Context
When building a distributed job scheduler, an atomic claiming mechanism is required so that multiple worker processes polling the same queue never execute the same job twice and do not suffer from severe lock contention under high load.

Common approaches:
1. **Redis + BullMQ / Redis Streams / Redis Lua Scripts**
2. **PostgreSQL with `SELECT ... FOR UPDATE SKIP LOCKED`**
3. **Application-level distributed locks (e.g. Redlock, Zookeeper, etcd)**

## Decision
We chose **PostgreSQL with `SELECT ... FOR UPDATE SKIP LOCKED`** as the single source of truth and atomic claiming engine.

## Rationale
1. **Single Source of Truth & ACID Consistency**:
   - Job scheduling requires persistent state, execution history, logs, retry counts, and DLQ entries.
   - Using Redis as a broker and PostgreSQL as a history store introduces dual-write anomalies, synchronization lag, and distributed transaction complexity.
   - With PostgreSQL row locking, the job creation, state mutation, execution logging, and retry scheduling all occur within atomic ACID boundaries.

2. **Zero Row-Lock Contention**:
   - Standard `SELECT ... FOR UPDATE` causes workers to block waiting for other workers to release locks.
   - `SKIP LOCKED` instructs PostgreSQL to immediately skip any rows that are already locked by concurrent transactions and return the next eligible unlocked rows.
   - This delivers linear throughput scaling across worker instances.

3. **Built-in Priority and Multi-Tenancy**:
   - PostgreSQL indexes allow combined ordering by `priority DESC, runAt ASC, createdAt ASC` with filtering on queue status and concurrency limits in a single atomic SQL CTE.

4. **Operational Simplicity**:
   - Zero additional operational dependencies (no Redis cluster management, memory limit tuning, or persistence sync issues).

## Trade-offs
- Database CPU and connection pool sizing must be managed properly.
- Mitigated by connection pooling (Prisma + PgBouncer) and adaptive exponential polling backoff on idle queues.
