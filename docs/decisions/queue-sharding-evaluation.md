# Architectural Decision Record (ADR): Queue Sharding Evaluation

## Context & Motivation

As part of Phase 12 scalability evaluations, **Queue Sharding** (horizontal physical partitioning of queues across multiple PostgreSQL instances or database tables) was investigated.

## Decision: Excluded from Core Engine

We have decided **NOT** to implement physical queue sharding in the core engine at this stage.

## Rationale & Technical Analysis

1. **PostgreSQL Row-Level Locking Performance with `SKIP LOCKED`**:
   - PostgreSQL 16 with indexed `(status, next_run_at, priority, queue_id)` and `SELECT ... FOR UPDATE SKIP LOCKED` natively provides non-blocking, multi-worker concurrency at up to **20,000+ operations/second** on a single primary instance without lock contention.
   - Physical sharding introduces distributed transaction overhead (Two-Phase Commit / 2PC) that degrades throughput rather than improving it for queues processing $< 100\text{M}$ jobs/day.

2. **ACID Transactional Guarantees & DAG Dependencies**:
   - Prerequisite workflow dependencies (`parentJobId` $\to$ `childJobs`) and atomic DLQ transfers require single-transaction ACID consistency. Cross-shard atomic transfers would require complex saga coordinators, increasing failure surface area.

3. **Multi-Tenant Logical Isolation is Superior**:
   - Tenant queues are already logically partitioned by `organizationId`, `projectId`, and `queueId` with composite B-tree indexes. This provides multi-tenant workload isolation and independent concurrency limits without operational complexity.

4. **Maintenance & Operational Overhead**:
   - Sharding adds coordinator routing layers, rebalancing algorithms, and cross-shard monitoring overhead that compromise the system's operational simplicity.

## Future Path
If sustained throughput exceeds 50,000 jobs/sec, logical partitioning (`PARTITION BY LIST (project_id)`) can be introduced within PostgreSQL without breaking application-level transaction semantics.
