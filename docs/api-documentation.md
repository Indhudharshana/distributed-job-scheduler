# Distributed Job Scheduler: Complete API Reference & Guide

This document provides a comprehensive REST API reference for the Distributed Job Scheduler.

Interactive Swagger documentation is available at [`http://localhost:4000/api/docs`](http://localhost:4000/api/docs) during local development.

---

## 1. Authentication & Base URL

- **Base URL**: `http://localhost:4000/api`
- **Authentication**: Bearer Token in `Authorization` header
  ```http
  Authorization: Bearer <your_jwt_access_token>
  ```
- **Standard Response Envelope**:
  ```json
  {
    "success": true,
    "data": { ... },
    "meta": {
      "requestId": "req_109283",
      "timestamp": "2026-08-21T15:30:00.000Z"
    }
  }
  ```

---

## 2. Authentication Endpoints

### 2.1 Register New Tenant & User
- **Method**: `POST /api/auth/register`
- **Rate Limit**: 20 requests / 60 seconds
- **Request Body**:
  ```json
  {
    "email": "sarah.chen@acme.dev",
    "password": "SecurePassword123!",
    "fullName": "Sarah Chen",
    "organizationName": "Acme Platform Corp"
  }
  ```
- **Example `curl`**:
  ```bash
  curl -X POST http://localhost:4000/api/auth/register \
    -H "Content-Type: application/json" \
    -d '{
      "email": "sarah.chen@acme.dev",
      "password": "SecurePassword123!",
      "fullName": "Sarah Chen",
      "organizationName": "Acme Platform Corp"
    }'
  ```

### 2.2 Login & Issue JWT
- **Method**: `POST /api/auth/login`
- **Rate Limit**: 20 requests / 60 seconds
- **Request Body**:
  ```json
  {
    "email": "admin@acme.dev",
    "password": "password123"
  }
  ```
- **Example `curl`**:
  ```bash
  curl -X POST http://localhost:4000/api/auth/login \
    -H "Content-Type: application/json" \
    -d '{
      "email": "admin@acme.dev",
      "password": "password123"
    }'
  ```

---

## 3. Project Management Endpoints

### 3.1 List Projects
- **Method**: `GET /api/projects`
- **Authorization**: All Authenticated Roles
- **Query Parameters**:
  - `page`: Page number (default: 1)
  - `limit`: Items per page (default: 25, max: 100)
- **Example `curl`**:
  ```bash
  curl -X GET http://localhost:4000/api/projects \
    -H "Authorization: Bearer $TOKEN"
  ```

### 3.2 Create Project
- **Method**: `POST /api/projects`
- **Authorization**: `ADMIN`, `PROJECT_MANAGER`
- **Request Body**:
  ```json
  {
    "name": "Payments Orchestration",
    "slug": "payments-orchestration",
    "description": "High-throughput payment gateway event processor"
  }
  ```

### 3.3 Delete Project
- **Method**: `DELETE /api/projects/:id`
- **Authorization**: `ADMIN`

---

## 4. Queue Management Endpoints

### 4.1 Create Queue
- **Method**: `POST /api/projects/:projectId/queues`
- **Authorization**: `ADMIN`, `PROJECT_MANAGER`
- **Request Body**:
  ```json
  {
    "name": "critical-tasks",
    "description": "High-priority transactional payment syncs",
    "priority": 90,
    "concurrencyLimit": 20,
    "retryPolicyId": "uuid-optional"
  }
  ```

### 4.2 Pause / Resume Circuit Breaker
- **Method**: `POST /api/queues/:queueId/pause` & `POST /api/queues/:queueId/resume`
- **Authorization**: `ADMIN`, `PROJECT_MANAGER`
- **Description**: Dynamically stops/resumes worker job claiming without stopping in-flight executions.

### 4.3 Get Queue Stats
- **Method**: `GET /api/queues/:queueId/stats`
- **Response**:
  ```json
  {
    "queueId": "q-uuid",
    "counts": {
      "queued": 14,
      "running": 3,
      "completed": 1280,
      "failed": 8,
      "deadLetter": 2
    },
    "metrics": {
      "avgDurationMs": 142,
      "throughputJobsPerHour": 480,
      "successRatePercent": 99.2
    }
  }
  ```

---

## 5. Job Ingestion Endpoints (5 Modes)

### Mode 1: Immediate Job
- **Method**: `POST /api/queues/:queueId/jobs`
- **Request Body**:
  ```json
  {
    "name": "Process Wire Transfer",
    "handlerType": "custom",
    "priority": 95,
    "idempotencyKey": "tx_wire_991823",
    "payload": {
      "account": "acc_88129",
      "amount": 50000
    },
    "parentJobId": "optional-prerequisite-job-uuid"
  }
  ```

### Mode 2: Delayed Job
- **Method**: `POST /api/queues/:queueId/jobs/delayed`
- **Request Body**:
  ```json
  {
    "name": "Send D+2 Follow-up Email",
    "delaySeconds": 172800,
    "payload": { "userId": "usr_912" }
  }
  ```

### Mode 3: Timestamp-Scheduled Job
- **Method**: `POST /api/queues/:queueId/jobs/scheduled`
- **Request Body**:
  ```json
  {
    "name": "Quarterly Tax Report Aggregation",
    "scheduledAt": "2026-10-01T00:00:00Z",
    "payload": { "quarter": "Q3-2026" }
  }
  ```

### Mode 4: Recurring Cron Schedule
- **Method**: `POST /api/queues/:queueId/jobs/recurring`
- **Request Body**:
  ```json
  {
    "name": "Daily Partition Prune",
    "cronExpression": "0 2 * * *",
    "timezone": "UTC",
    "payload": { "retentionDays": 90 }
  }
  ```

### Mode 5: Batch of Jobs (Atomic Ingestion)
- **Method**: `POST /api/queues/:queueId/jobs/batch`
- **Request Body**:
  ```json
  {
    "batchName": "Bulk User Avatar Resize",
    "jobs": [
      { "name": "Avatar user_1.png", "payload": { "file": "u1.png" } },
      { "name": "Avatar user_2.png", "payload": { "file": "u2.png" } }
    ]
  }
  ```

---

## 6. Observability & Telemetry Endpoints

### 6.1 Job Execution History
- **Method**: `GET /api/jobs/:id/executions`
- **Returns**: Array of all execution attempts with duration, worker ID, error details, and memory usage.

### 6.2 Stream Logs
- **Method**: `GET /api/jobs/:id/logs?level=ERROR`
- **Returns**: Array of append-only structured logs emitted by workers.

### 6.3 System Metrics Overview
- **Method**: `GET /api/metrics/overview`
- **Returns**: Global job totals, active worker count, throughput rates, and failure classifications.

### 6.4 Registered Worker Daemons
- **Method**: `GET /api/workers`
- **Returns**: Worker process IDs, hostnames, statuses (`ACTIVE`, `DRAINING`, `TERMINATED`, `STALE`), and CPU/memory heartbeats.

---

## 7. Dead Letter Queue (DLQ) Management

### 7.1 List DLQ Jobs
- **Method**: `GET /api/dead-letter?isResolved=false`

### 7.2 Replay DLQ Job
- **Method**: `POST /api/dead-letter/:id/retry`
- **Authorization**: `ADMIN`, `PROJECT_MANAGER`

### 7.3 Resolve / Dismiss DLQ Job
- **Method**: `POST /api/dead-letter/:id/resolve`
- **Authorization**: `ADMIN`, `PROJECT_MANAGER`
- **Request Body**:
  ```json
  { "notes": "Upstream service bug resolved; safely dismissed" }
  ```
