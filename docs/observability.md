# Distributed Job Scheduler Observability & Telemetry

## 1. Request Tracing & Correlation IDs

Every user request, job submission, queue poll, and execution lifecycle step is unified by a deterministic Correlation ID:

```
[Client / API Gateway] ──(x-request-id: req_abc123)──▶ [API Ingestion]
                                                              │
                                                              ▼
                                                   [Job Row Created]
                                             (idempotencyKey / metadata)
                                                              │
                                                              ▼
                                                   [Worker Node Claims]
                                           (Worker ID: worker-node-us-east-1)
                                                              │
                                                              ▼
                                                   [JobExecution Record]
                                                 (exec_uuid_987, attempt #1)
                                                              │
                                                              ▼
                                                   [Append-Only JobLog]
                                             (INFO, timestamp, message)
```

1. **API Ingestion**: `x-request-id` header is extracted or generated via `generateCorrelationId('req')`.
2. **Database Persistence**: Request ID is stored in `meta.requestId` and associated `JobLog` entries.
3. **Execution Trace**: Every attempt generates an immutable `JobExecution` record (`attemptNumber`, `workerId`, `startedAt`, `completedAt`, `durationMs`, `memoryUsageBytes`).

---

## 2. Structured Logging & Secret Redaction

All services log in JSON format using **Pino**. 

### 2.1 Security & Secret Redaction Guarantee
The logger strictly redacts sensitive authentication parameters at the engine level:
- `password`, `passwordHash`
- `token`, `jwt`, `accessToken`, `refreshToken`
- `authorization` headers
- `apiKey`, `clientSecret`
- `cookie` headers

```json
{
  "level": "INFO",
  "time": "2026-08-21T12:00:00.000Z",
  "pid": 1234,
  "hostname": "worker-node-1",
  "name": "job-executor",
  "jobId": "job_01h9a8b7c6d5e4f3g2h1",
  "workerId": "worker-node-1",
  "attemptNumber": 1,
  "msg": "Job completed successfully in 245ms"
}
```

---

## 3. Error Classification Taxonomy

Errors occurring across API ingestion, queueing, and worker execution are categorized into six standard failure modes:

| Category | Trigger Condition | Example Root Cause |
| :--- | :--- | :--- |
| `VALIDATION_ERROR` | Schema validation rejection | Malformed payload, invalid cron expression, non-ISO timestamp. |
| `BUSINESS_ERROR` | Domain constraint or security violation | Illegal job state transition, IDOR cross-tenant access, duplicate idempotency key conflict. |
| `INFRASTRUCTURE_ERROR` | Underlying system component failure | PostgreSQL network disconnection (`ECONNREFUSED`), disk space exhaustion, replica lag. |
| `EXECUTION_ERROR` | Exception thrown within job handler code | Uncaught JavaScript exception in custom task handler. |
| `TIMEOUT` | Task run time exceeds configured ceiling | Duration exceeded `Job.timeoutMs` (defaults to 300,000ms / 5 min). |
| `WORKER_FAILURE` | Node crash or heartbeat expiration | Stale Worker Reaper detected heartbeat silence $> 30\text{s}$. |

---

## 4. Observability & Telemetry REST APIs

### 4.1 System Overview Metrics
- **Endpoint**: `GET /api/metrics/overview`
- **Access**: Private (JWT Authenticated)
- **Response**:
```json
{
  "success": true,
  "data": {
    "totalJobs": 14250,
    "completedJobs": 13800,
    "failedJobs": 210,
    "deadLetterJobs": 40,
    "queuedJobs": 120,
    "runningJobs": 80,
    "scheduledJobs": 50,
    "jobsPerMinute": 230.5,
    "averageExecutionDurationMs": 185,
    "queueDepth": 200,
    "activeWorkers": 12,
    "staleWorkers": 0,
    "retryRatePercent": 4.2,
    "successRatePercent": 98.22,
    "errorClassifications": {
      "VALIDATION_ERROR": 12,
      "BUSINESS_ERROR": 5,
      "INFRASTRUCTURE_ERROR": 8,
      "EXECUTION_ERROR": 160,
      "TIMEOUT": 25,
      "WORKER_FAILURE": 0
    }
  }
}
```

### 4.2 Job Execution History
- **Endpoint**: `GET /api/jobs/:id/executions`
- **Response**: Array of execution attempts with attempt number, worker ID, start/completion timestamps, duration, memory usage, and error stack traces.

### 4.3 Append-Only Job Logs
- **Endpoint**: `GET /api/jobs/:id/logs?level=INFO`
- **Response**: Chronological stream of execution logs (`DEBUG`, `INFO`, `WARN`, `ERROR`).

### 4.4 Job Retry History
- **Endpoint**: `GET /api/jobs/:id/retries`
- **Response**: Chronological audit trail of mathematical backoff calculations, strategy used, calculated delay, and failure reasons.
