# REST API Specification & Endpoint Documentation

## Base URL
`/api`

All endpoints return JSON wrapped in the standardized response envelope with full request correlation tracking (`x-request-id`).

---

## 1. Standard Response Formats

### Success Envelope
```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "requestId": "req_8x9a2b1c4d5e6f7g",
    "timestamp": "2026-08-21T12:00:00.000Z",
    "pagination": {
      "page": 1,
      "limit": 25,
      "total": 100,
      "totalPages": 4,
      "hasNextPage": true,
      "hasPrevPage": false
    }
  }
}
```

### Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "DeadLetterJob with ID 'dlq_123' was not found",
    "details": null
  },
  "meta": {
    "requestId": "req_8x9a2b1c4d5e6f7g",
    "timestamp": "2026-08-21T12:00:00.000Z"
  }
}
```

---

## 2. Authentication Endpoints

- `POST /api/auth/register`: Atomic registration provisioning `User`, default `Organization`, `Project`, `RetryPolicy`, and `Queue`.
- `POST /api/auth/login`: Authenticates credentials with bcrypt and issues signed JWT.
- `GET /api/auth/me`: Current authenticated user profile and memberships.

---

## 3. Project Management Endpoints

- `POST /api/projects`: Create project in user's active organization.
- `GET /api/projects`: List accessible projects with pagination and backlog summaries.
- `GET /api/projects/:id`: Get project details with attached queues.
- `PATCH /api/projects/:id`: Update project metadata (`name`, `description`).
- `DELETE /api/projects/:id`: Delete project and cascade all child resources (Admin role).

---

## 4. Queue Management Endpoints

- `POST /api/projects/:projectId/queues`: Create a partitioned queue with priority (1–100) and concurrency limit (1–1000).
- `GET /api/projects/:projectId/queues`: List all queues for a project with real-time backlog counts.
- `GET /api/queues/:queueId`: Get queue configuration and attached retry policy.
- `PATCH /api/queues/:queueId`: Update queue configuration dynamically.
- `DELETE /api/queues/:queueId`: Delete a queue.
- `POST /api/queues/:queueId/pause`: Circuit breaker: Pause job claiming.
- `POST /api/queues/:queueId/resume`: Circuit breaker: Resume job claiming.
- `GET /api/queues/:queueId/stats`: Real-time queue telemetry (queued, running, completed, failed, dead-letter, avg duration, throughput, success rate %).

---

## 5. Job Ingestion & Lifecycle Endpoints

- `POST /api/queues/:queueId/jobs`: Ingest immediate job (`status = QUEUED`, `nextRunAt = NOW()`).
- `POST /api/queues/:queueId/jobs/delayed`: Ingest delayed job (`status = SCHEDULED`, `delayMs` or `delaySeconds`).
- `POST /api/queues/:queueId/jobs/scheduled`: Ingest timestamp scheduled job (`status = SCHEDULED`, `scheduledAt`).
- `POST /api/queues/:queueId/jobs/recurring`: Register recurring cron schedule (`cronExpression`, `timezone`).
- `POST /api/queues/:queueId/jobs/batch`: Ingest atomic batch of up to 1,000 jobs linked to parent `JobBatch`.
- `GET /api/jobs`: Query & filter jobs across queues, statuses, priorities, dates, and workers with cursor & offset pagination.
- `GET /api/jobs/:id`: Fetch job details, execution attempts, retry logs, and stream logs.
- `GET /api/jobs/:id/retries`: Fetch chronological retry calculation history for a job.
- `POST /api/jobs/:id/cancel`: Cancel pending or scheduled job.
- `POST /api/jobs/:id/retry`: Manually re-queue failed or cancelled job.

---

## 6. Dead Letter Queue (DLQ) Management Endpoints

All DLQ endpoints require JWT authentication and enforce tenant boundaries to prevent cross-organization IDOR data access.

### 6.1 List Dead Letter Jobs
- **Path**: `GET /api/dead-letter`
- **Access**: Private
- **Query Parameters**:
  - `page`, `limit` (pagination)
  - `queueId` (optional queue filter)
  - `isResolved` (`true` | `false`)
- **Response (`200 OK`)**:
```json
{
  "success": true,
  "data": [
    {
      "id": "dlq_01h9a8b7c6d5e4f3g2h1",
      "jobId": "job_01h9a8b7c6d5e4f3g2h1",
      "queueId": "q_critical_123",
      "originalError": {
        "name": "PaymentGatewayError",
        "message": "Card processor unavailable"
      },
      "attemptsCount": 3,
      "payloadSnapshot": { "chargeId": "ch_12345" },
      "failedAt": "2026-08-21T12:30:00.000Z",
      "isResolved": false,
      "resolvedAt": null,
      "resolvedByUserId": null,
      "resolutionNotes": null
    }
  ]
}
```

### 6.2 Get Single Dead Letter Job Details
- **Path**: `GET /api/dead-letter/:id`
- **Access**: Private
- **Response (`200 OK`)**: Returns DLQ item with associated `job`, `executions` (all failed attempts with stack traces), and `retries`.

### 6.3 Replay / Manual Retry Dead Letter Job
- **Path**: `POST /api/dead-letter/:id/retry`
- **Access**: Private
- **Description**: Marks the DLQ entry as resolved and immediately re-queues the parent job for execution (`status = QUEUED`, `nextRunAt = NOW()`).
- **Response (`200 OK`)**:
```json
{
  "success": true,
  "data": {
    "success": true,
    "job": {
      "id": "job_01h9a8b7c6d5e4f3g2h1",
      "status": "QUEUED",
      "nextRunAt": "2026-08-21T12:35:00.000Z"
    }
  }
}
```

### 6.4 Resolve / Acknowledge Dead Letter Job
- **Path**: `POST /api/dead-letter/:id/resolve`
- **Access**: Private
- **Request Body**:
```json
{
  "notes": "Acknowledged and resolved manually after fixing corrupted external payload"
}
```
- **Response (`200 OK`)**:
```json
{
  "success": true,
  "data": {
    "success": true,
    "deadLetterJob": {
      "id": "dlq_01h9a8b7c6d5e4f3g2h1",
      "isResolved": true,
      "resolvedAt": "2026-08-21T12:36:00.000Z",
      "resolutionNotes": "Acknowledged and resolved manually after fixing corrupted external payload"
    }
  }
}
```
