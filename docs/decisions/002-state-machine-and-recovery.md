# Architecture Decision Record (ADR) 002: Job State Machine and Crash Recovery Subsystem

## Context
Worker processes can fail at any point in their lifecycle due to:
- Out of Memory (OOM) killer
- Hardware crash / network disconnect
- Abrupt process termination (`SIGKILL`)
- Long-running unhandled synchronous blocking tasks

Jobs must never be permanently lost or stuck in `RUNNING` or `CLAIMED` states when a worker crashes.

## Decision
We implemented a two-part resilience mechanism:
1. **Heartbeat Protocol**: Every worker emits an asynchronous heartbeat every 5,000ms updating `lastHeartbeatAt` and telemetry in PostgreSQL.
2. **Reaper Daemon**: A background sweeper identifies workers whose `lastHeartbeatAt < NOW() - 30s` and automatically transitions orphaned jobs back to `RETRYING` or `QUEUED` (incrementing attempt counters) or routes them to `DEAD_LETTER` if max attempts have elapsed.

## State Transitions
```
SCHEDULED -> QUEUED -> CLAIMED -> RUNNING -> COMPLETED
                                      |
                                      +--> RETRYING (if attempt < maxAttempts)
                                      |      |
                                      |      +--> Backoff delay -> QUEUED
                                      |
                                      +--> DEAD_LETTER (if attempt >= maxAttempts)
                                      |
                                      +--> CANCELLED (user abort)
```

## Idempotency
Each job supports a client-specified `idempotencyKey`. A PostgreSQL unique index on `(projectId, queueId, idempotencyKey)` ensures duplicate requests return the original job instance without duplicate creation or execution.
