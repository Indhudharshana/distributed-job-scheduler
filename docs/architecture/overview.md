# Distributed Job Scheduler: System Architecture Overview

## 1. Executive Architecture Summary
The Distributed Job Scheduler is designed to provide high-throughput, multi-tenant background task execution with at-least-once delivery guarantees, automatic retries with exponential backoff and full jitter, Dead Letter Queue routing, and resilient worker crash recovery.

## 2. Core Components

```
+-----------------------------------------------------------------------------------+
|                                Client Layer                                       |
|     +---------------------------+       +-----------------------------------+     |
|     |  React + TypeScript Web   |       |   External REST API Clients       |     |
|     |     Management Console    |       |         & SDK Consumers           |     |
|     +-------------+-------------+       +-----------------+-----------------+     |
+-------------------|---------------------------------------|-----------------------+
                    |                                       |
                    v                                       v
+-----------------------------------------------------------------------------------+
|                               Ingress / API Service                               |
|     +-----------------------------------------------------------------------+     |
|     | Express + TypeScript Gateway (Port 4000)                              |     |
|     |  - Request Correlation Tracing (x-request-id)                         |     |
|     |  - Structured Pino Request & Response Logging                         |     |
|     |  - Zod Request & Query Payload Validation                             |     |
|     |  - JWT Authentication & RBAC Access Control                           |     |
|     |  - Standardized JSON Response & Error Envelope                        |     |
|     |  - Health & Deep Database Diagnostic Endpoints (/api/health)          |     |
|     +-----------------------------------+-----------------------------------+     |
+-----------------------------------------|-----------------------------------------+
                                          |
                                          v
+-----------------------------------------------------------------------------------+
|                         Storage Layer (PostgreSQL 16)                             |
|  - Relational Single Source of Truth (SSoT)                                       |
|  - Zero-Contention Atomic Job Claiming via `SELECT ... FOR UPDATE SKIP LOCKED`    |
|  - Persistent Executions, Heartbeats, Job Logs, and DLQ Records                   |
+-----------------------------------------------------------------------------------+
                                          ^
                                          |
+-----------------------------------------|-----------------------------------------+
|                       Distributed Worker Fleet                                    |
|     +-----------------------------------+-----------------------------------+     |
|     | Worker Node (Autonomous Process)                                      |     |
|     |  - Concurrency Slot Manager (e.g. 10 Concurrent Tasks)                |     |
|     |  - Atomic DB Poller with Exponential Backoff on Empty Queues          |     |
|     |  - Sandboxed Handler Invoker with Execution Timeout Ceiling           |     |
|     |  - Async Heartbeat Emitter (Every 5,000ms)                            |     |
|     |  - Graceful Shutdown Coordinator (SIGTERM/SIGINT -> DRAINING)         |     |
|     +-----------------------------------------------------------------------+     |
|     +-----------------------------------------------------------------------+     |
|     | Daemon Services                                                       |     |
|     |  - Stale Worker & Orphaned Job Reaper (detects heartbeat timeout)     |     |
|     |  - Cron Scheduler Dispatcher (evaluates recurring cron expressions)   |     |
|     +-----------------------------------------------------------------------+     |
+-----------------------------------------------------------------------------------+
```

## 3. High-Throughput Locking Mechanics
Instead of relying on external distributed lock managers or Redis locks, all job queue polling and assignment is handled natively by PostgreSQL using:
```sql
SELECT ... FOR UPDATE SKIP LOCKED
```
This guarantees:
- No two workers can claim the same job simultaneously.
- Workers never wait or block each other when claiming different jobs.
- Queue-level concurrency limits and priority weighting are enforced in the same transactional query.
