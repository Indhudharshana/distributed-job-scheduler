# Phase 12 Bonus Features: Architecture, Reliability & Security

This document outlines the design, security considerations, and failure modes of the five bonus capabilities introduced in Phase 12.

---

## 1. Server-Side Role-Based Access Control (RBAC)

### 1.1 Permission Matrix
Access control is enforced strictly on the API layer via [`rbac.middleware.ts`](file:///C:/Users/DELL/.gemini/antigravity/scratch/distributed-job-scheduler/apps/api/src/middleware/rbac.middleware.ts):

| Operation | `ADMIN` | `PROJECT_MANAGER` | `DEVELOPER` | `VIEWER` |
| :--- | :---: | :---: | :---: | :---: |
| **Delete Project** | ✅ | ❌ | ❌ | ❌ |
| **Create / Update Project** | ✅ | ✅ | ❌ | ❌ |
| **Create / Delete Queue** | ✅ | ✅ | ❌ | ❌ |
| **Pause / Resume Circuit Breaker** | ✅ | ✅ | ❌ | ❌ |
| **Replay / Resolve DLQ Jobs** | ✅ | ✅ | ❌ | ❌ |
| **Enqueue / Retry / Cancel Jobs** | ✅ | ✅ | ✅ | ❌ |
| **Read Queues / Jobs / Metrics / Logs** | ✅ | ✅ | ✅ | ✅ |

### 1.2 Security & IDOR Enforcement
- In addition to role authorization, multi-tenant boundaries (`organizationId`) are verified via `OrganizationMember` composite keys before any resource is accessed or mutated.

---

## 2. API Rate Limiting

### 2.1 Token Bucket Algorithm
Implemented in [`rate-limiter.middleware.ts`](file:///C:/Users/DELL/.gemini/antigravity/scratch/distributed-job-scheduler/apps/api/src/middleware/rate-limiter.middleware.ts):
- **Authentication Endpoints** (`/api/auth/login`, `/api/auth/register`): $20\text{ req} / 60\text{s}$ (prevents credential stuffing).
- **Job Creation Endpoints** (`/api/queues/:queueId/jobs/*`): $300\text{ req} / 60\text{s}$ per tenant (prevents memory backlog saturation).
- **Telemetry Aggregation** (`/api/metrics/overview`): $60\text{ req} / 60\text{s}$ (prevents expensive database query spam).

### 2.2 Standardized HTTP Headers
- `X-RateLimit-Limit`: Maximum requests permitted per window.
- `X-RateLimit-Remaining`: Tokens remaining in current window.
- `X-RateLimit-Reset`: Seconds until token bucket replenishment.
- `Retry-After`: Returned on HTTP `429 Too Many Requests`.

---

## 3. Real-Time WebSocket Telemetry Server

### 3.1 Architecture
The WebSocket Broadcaster (`apps/api/src/websocket/server.ts`) attaches to the HTTP server at `/ws`:
- **Heartbeat & Status Feed**: Emits worker node state transitions (`ACTIVE`, `DRAINING`, `TERMINATED`, `STALE`).
- **Job State Events**: Emits `JOB_STATUS_CHANGED` events (`QUEUED`, `CLAIMED`, `RUNNING`, `COMPLETED`, `FAILED`, `DEAD_LETTER`).
- **Queue Backlogs**: Broadcasts in-flight depth updates to live dashboard sessions.
- **Fail-safe Fallback**: Frontend seamlessly falls back to 5-second polling if WebSocket connection drops or is blocked by intermediate firewalls.

---

## 4. Distributed Locking via PostgreSQL Advisory Locks

### 4.1 Implementation
- Uses PostgreSQL engine-native `pg_try_advisory_lock(hashtext($1))` and `pg_advisory_unlock(hashtext($1))` in [`DistributedLockService`](file:///C:/Users/DELL/.gemini/antigravity/scratch/distributed-job-scheduler/packages/database/src/distributed-lock.service.ts).
- **Zero Additional Infrastructure**: Avoids Redis/Redlock operational overhead, split-brain failure modes, and clock drift vulnerabilities.
- **Guaranteed Single Leader**: Ensures cron promotion sweeps and stale worker reaper cycles execute on exactly one node at any instant.

---

## 5. Workflow Dependencies (Directed Acyclic Graph)

### 5.1 Prerequisite Lifecycle
1. **Submission**: A job submitted with `parentJobId` checks the parent's status. If parent is not `COMPLETED`, the child enters `SCHEDULED`.
2. **Promotion on Success**: When the parent job finishes with `COMPLETED`, the worker executor atomically updates all child jobs where `parentJobId = parent.id AND status = 'SCHEDULED'` to `QUEUED`.
3. **Cascade on Permanent DLQ Failure**: If the parent job exhausts its max retry attempts and enters `DEAD_LETTER`, child jobs are automatically cancelled with error code `DEPENDENCY_FAILED`.
