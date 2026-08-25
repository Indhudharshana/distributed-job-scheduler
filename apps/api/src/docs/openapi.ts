export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Distributed Job Scheduler API',
    version: '1.0.0',
    description:
      'High-reliability, production-grade distributed job scheduler API with atomic row-level claiming, configurable retry policies, dead-letter queue, DAG workflow dependencies, and real-time observability.',
    contact: {
      name: 'Platform Engineering Team',
      email: 'platform@scheduler.internal',
    },
  },
  servers: [
    {
      url: 'http://localhost:4000',
      description: 'Local Development Server',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'JWT Authorization token. Format: Bearer <token>',
      },
    },
    schemas: {
      ApiResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: { type: 'object' },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Invalid input parameters' },
              details: { type: 'object' },
            },
          },
          meta: {
            type: 'object',
            properties: {
              requestId: { type: 'string', example: 'req_clq98124' },
              timestamp: { type: 'string', format: 'date-time' },
              pagination: {
                type: 'object',
                properties: {
                  page: { type: 'integer', example: 1 },
                  limit: { type: 'integer', example: 25 },
                  total: { type: 'integer', example: 150 },
                  totalPages: { type: 'integer', example: 6 },
                  hasNextPage: { type: 'boolean', example: true },
                  hasPrevPage: { type: 'boolean', example: false },
                },
              },
            },
          },
        },
      },
      UserDTO: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          email: { type: 'string', format: 'email', example: 'admin@acme.dev' },
          fullName: { type: 'string', example: 'Sarah Chen' },
          role: { type: 'string', enum: ['ADMIN', 'PROJECT_MANAGER', 'DEVELOPER', 'VIEWER'] },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ProjectDTO: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          organizationId: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Infrastructure & Core Engine' },
          slug: { type: 'string', example: 'infra-core-engine' },
          description: { type: 'string', example: 'Distributed job orchestration cluster' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      QueueDTO: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          projectId: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'critical-tasks' },
          description: { type: 'string', example: 'High-priority transactional tasks' },
          priority: { type: 'integer', minimum: 1, maximum: 100, example: 90 },
          concurrencyLimit: { type: 'integer', minimum: 1, maximum: 1000, example: 20 },
          rateLimitPerMinute: { type: 'integer', nullable: true, example: 600 },
          isPaused: { type: 'boolean', example: false },
          retryPolicyId: { type: 'string', format: 'uuid', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      JobDTO: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          projectId: { type: 'string', format: 'uuid' },
          queueId: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Sync Stripe Invoices' },
          handlerType: { type: 'string', example: 'http' },
          status: {
            type: 'string',
            enum: ['QUEUED', 'SCHEDULED', 'CLAIMED', 'RUNNING', 'COMPLETED', 'FAILED', 'RETRY_WAITING', 'DEAD_LETTER', 'CANCELLED', 'TIMED_OUT'],
            example: 'QUEUED',
          },
          priority: { type: 'integer', example: 90 },
          payload: { type: 'object', example: { customerId: 'cus_N871aG6', amount: 4999 } },
          result: { type: 'object', nullable: true },
          errorDetails: { type: 'object', nullable: true },
          idempotencyKey: { type: 'string', nullable: true, example: 'idem_stripe_001' },
          nextRunAt: { type: 'string', format: 'date-time' },
          claimedAt: { type: 'string', format: 'date-time', nullable: true },
          startedAt: { type: 'string', format: 'date-time', nullable: true },
          completedAt: { type: 'string', format: 'date-time', nullable: true },
          attemptCount: { type: 'integer', example: 0 },
          maxAttempts: { type: 'integer', example: 3 },
          timeoutMs: { type: 'integer', example: 300000 },
          claimedByWorkerId: { type: 'string', nullable: true },
          parentJobId: { type: 'string', format: 'uuid', nullable: true },
          version: { type: 'integer', example: 1 },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      JobExecutionDTO: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          jobId: { type: 'string', format: 'uuid' },
          workerId: { type: 'string' },
          attemptNumber: { type: 'integer', example: 1 },
          status: { type: 'string', enum: ['RUNNING', 'COMPLETED', 'FAILED', 'TIMED_OUT', 'CANCELLED'] },
          startedAt: { type: 'string', format: 'date-time' },
          completedAt: { type: 'string', format: 'date-time', nullable: true },
          durationMs: { type: 'integer', nullable: true, example: 145 },
          errorDetails: { type: 'object', nullable: true },
          memoryUsageBytes: { type: 'integer', nullable: true },
        },
      },
      JobLogDTO: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1042 },
          jobId: { type: 'string', format: 'uuid' },
          jobExecutionId: { type: 'string', format: 'uuid', nullable: true },
          workerId: { type: 'string', nullable: true },
          level: { type: 'string', enum: ['DEBUG', 'INFO', 'WARN', 'ERROR'] },
          message: { type: 'string', example: 'Execution attempt completed in 145ms' },
          metadata: { type: 'object', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      DeadLetterJobDTO: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          jobId: { type: 'string', format: 'uuid' },
          queueId: { type: 'string', format: 'uuid' },
          originalError: { type: 'object' },
          attemptsCount: { type: 'integer', example: 3 },
          payloadSnapshot: { type: 'object' },
          failedAt: { type: 'string', format: 'date-time' },
          isResolved: { type: 'boolean', example: false },
          resolvedAt: { type: 'string', format: 'date-time', nullable: true },
          resolvedByUserId: { type: 'string', nullable: true },
          resolutionNotes: { type: 'string', nullable: true },
        },
      },
      WorkerDTO: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'worker-node-prod-01' },
          hostname: { type: 'string', example: 'node-us-east-prod-1.internal' },
          processId: { type: 'integer', example: 10452 },
          status: { type: 'string', enum: ['ACTIVE', 'DRAINING', 'TERMINATED', 'DEAD', 'STALE'] },
          concurrencyLimit: { type: 'integer', example: 10 },
          activeJobsCount: { type: 'integer', example: 2 },
          startedAt: { type: 'string', format: 'date-time' },
          lastHeartbeatAt: { type: 'string', format: 'date-time' },
          lastHeartbeat: {
            type: 'object',
            nullable: true,
            properties: {
              timestamp: { type: 'string', format: 'date-time' },
              memoryUsageBytes: { type: 'integer' },
              cpuUsagePercent: { type: 'number' },
            },
          },
        },
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        summary: 'System Health Check',
        description: 'Verify database connectivity, query latency ping, and service uptime.',
        tags: ['System Health'],
        responses: {
          200: {
            description: 'System is fully operational',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiResponse' } } },
          },
          503: { description: 'Database connectivity outage' },
        },
      },
    },
    '/api/auth/register': {
      post: {
        summary: 'Register New User & Tenant Organization',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password', 'fullName', 'organizationName'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'lead.dev@acme.dev' },
                  password: { type: 'string', minLength: 8, example: 'SecurePassword123!' },
                  fullName: { type: 'string', example: 'Sarah Chen' },
                  organizationName: { type: 'string', example: 'Acme Platform Corp' },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'User, organization, and default project created' },
          400: { description: 'Validation Error or duplicate email' },
          429: { description: 'Rate Limit Exceeded (20 req/min)' },
        },
      },
    },
    '/api/auth/login': {
      post: {
        summary: 'Authenticate User & Issue JWT Token',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'admin@acme.dev' },
                  password: { type: 'string', example: 'password123' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Authentication successful; returns JWT bearer token' },
          401: { description: 'Invalid email or password' },
          429: { description: 'Rate Limit Exceeded' },
        },
      },
    },
    '/api/auth/me': {
      get: {
        summary: 'Get Current Authenticated User Profile',
        tags: ['Authentication'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'User profile with organization memberships' },
          401: { description: 'Unauthorized' },
        },
      },
    },
    '/api/projects': {
      get: {
        summary: 'List Projects Accessible to User',
        tags: ['Projects'],
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 25 } },
        ],
        responses: {
          200: { description: 'List of projects with pagination metadata' },
        },
      },
      post: {
        summary: 'Create Project (Requires ADMIN or PROJECT_MANAGER)',
        tags: ['Projects'],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', minLength: 2, example: 'Payment Pipeline' },
                  slug: { type: 'string', example: 'payment-pipeline' },
                  description: { type: 'string', example: 'Payment gateway sync cluster' },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Project created successfully' },
          403: { description: 'Forbidden (requires Management access)' },
        },
      },
    },
    '/api/projects/{id}': {
      get: {
        summary: 'Get Project Details by ID or Slug',
        tags: ['Projects'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Project details and attached queues' },
          404: { description: 'Project not found' },
        },
      },
      delete: {
        summary: 'Delete Project (Requires ADMIN)',
        tags: ['Projects'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Project deleted' },
          403: { description: 'Forbidden (requires ADMIN role)' },
        },
      },
    },
    '/api/projects/{projectId}/queues': {
      get: {
        summary: 'List Queues in Project with Backlog Metrics',
        tags: ['Queues'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'projectId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Queues list with queued/running/completed job counts' },
        },
      },
      post: {
        summary: 'Create Queue in Project (Requires ADMIN or PROJECT_MANAGER)',
        tags: ['Queues'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'projectId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', minLength: 2, example: 'critical-tasks' },
                  description: { type: 'string', example: 'High priority transactional tasks' },
                  priority: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
                  concurrencyLimit: { type: 'integer', minimum: 1, maximum: 1000, default: 10 },
                  retryPolicyId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Queue created' },
          409: { description: 'Queue name conflict in project' },
        },
      },
    },
    '/api/queues/{queueId}': {
      get: {
        summary: 'Get Queue Details & Attached Policy',
        tags: ['Queues'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Queue configuration' }, 404: { description: 'Queue not found' } },
      },
      patch: {
        summary: 'Update Queue Configuration',
        tags: ['Queues'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Queue updated' } },
      },
    },
    '/api/queues/{queueId}/pause': {
      post: {
        summary: 'Pause Queue (Circuit Breaker)',
        tags: ['Queues'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Queue paused; workers will skip claiming' } },
      },
    },
    '/api/queues/{queueId}/resume': {
      post: {
        summary: 'Resume Queue',
        tags: ['Queues'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Queue resumed for claiming' } },
      },
    },
    '/api/queues/{queueId}/stats': {
      get: {
        summary: 'Get Real-Time Queue Backlog & Performance Telemetry',
        tags: ['Queues'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Status counts, throughput rate, and success percentages' } },
      },
    },
    '/api/queues/{queueId}/jobs': {
      post: {
        summary: 'Submit Immediate Job (Mode 1)',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'payload'],
                properties: {
                  name: { type: 'string', example: 'Process Invoice' },
                  payload: { type: 'object', example: { invoiceId: 'inv_102' } },
                  priority: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
                  idempotencyKey: { type: 'string', example: 'idem_inv_102' },
                  parentJobId: { type: 'string', format: 'uuid', description: 'DAG prerequisite parent job' },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Job enqueued' } },
      },
    },
    '/api/queues/{queueId}/jobs/delayed': {
      post: {
        summary: 'Submit Delayed Job (Mode 2)',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'payload'],
                properties: {
                  name: { type: 'string', example: 'Send Reminder Email' },
                  delayMs: { type: 'integer', example: 60000 },
                  delaySeconds: { type: 'integer', example: 60 },
                  payload: { type: 'object' },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Delayed job scheduled' } },
      },
    },
    '/api/queues/{queueId}/jobs/scheduled': {
      post: {
        summary: 'Submit Timestamp-Scheduled Job (Mode 3)',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'payload', 'scheduledAt'],
                properties: {
                  name: { type: 'string', example: 'Monthly Payroll Dispatch' },
                  scheduledAt: { type: 'string', format: 'date-time', example: '2026-09-01T00:00:00Z' },
                  payload: { type: 'object' },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Scheduled job registered' } },
      },
    },
    '/api/queues/{queueId}/jobs/recurring': {
      post: {
        summary: 'Register Recurring Cron Schedule (Mode 4)',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'cronExpression', 'payload'],
                properties: {
                  name: { type: 'string', example: 'Nightly Database Vacuum' },
                  cronExpression: { type: 'string', example: '0 2 * * *' },
                  timezone: { type: 'string', default: 'UTC' },
                  payload: { type: 'object' },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Recurring cron registered' } },
      },
    },
    '/api/queues/{queueId}/jobs/batch': {
      post: {
        summary: 'Submit Atomic Batch of Jobs (Mode 5 - up to 1,000 jobs)',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'queueId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['jobs'],
                properties: {
                  batchName: { type: 'string', example: 'Bulk Image Resize' },
                  jobs: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['name', 'payload'],
                      properties: {
                        name: { type: 'string' },
                        payload: { type: 'object' },
                        priority: { type: 'integer' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Batch created atomically' } },
      },
    },
    '/api/jobs': {
      get: {
        summary: 'Search & Filter Jobs with Pagination',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'projectId', in: 'query', schema: { type: 'string' } },
          { name: 'queueId', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'priority', in: 'query', schema: { type: 'integer' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 25 } },
          { name: 'cursor', in: 'query', schema: { type: 'string' } },
        ],
        responses: { 200: { description: 'Paginated jobs list' } },
      },
    },
    '/api/jobs/{id}': {
      get: {
        summary: 'Get Job Details, Execution History & Logs',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Full job detail DTO' }, 404: { description: 'Job not found' } },
      },
    },
    '/api/jobs/{id}/executions': {
      get: {
        summary: 'List Execution Attempts for a Job',
        tags: ['Observability'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Execution attempts with duration and error traces' } },
      },
    },
    '/api/jobs/{id}/logs': {
      get: {
        summary: 'Fetch Append-Only Stream Logs for a Job',
        tags: ['Observability'],
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'level', in: 'query', schema: { type: 'string', enum: ['DEBUG', 'INFO', 'WARN', 'ERROR'] } },
        ],
        responses: { 200: { description: 'Array of structured execution logs' } },
      },
    },
    '/api/jobs/{id}/cancel': {
      post: {
        summary: 'Cancel Pending or Scheduled Job',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Job cancelled' }, 400: { description: 'Invalid transition' } },
      },
    },
    '/api/jobs/{id}/retry': {
      post: {
        summary: 'Manually Retry Failed / Cancelled Job',
        tags: ['Jobs'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Job re-queued for execution' } },
      },
    },
    '/api/dead-letter': {
      get: {
        summary: 'List Dead Letter Queue (DLQ) Entries',
        tags: ['Dead Letter Queue'],
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'queueId', in: 'query', schema: { type: 'string' } },
          { name: 'isResolved', in: 'query', schema: { type: 'boolean' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 25 } },
        ],
        responses: { 200: { description: 'DLQ entries with error traces' } },
      },
    },
    '/api/dead-letter/{id}/retry': {
      post: {
        summary: 'Replay DLQ Job (Re-queue & Mark Resolved)',
        tags: ['Dead Letter Queue'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'DLQ job re-enqueued successfully' } },
      },
    },
    '/api/dead-letter/{id}/resolve': {
      post: {
        summary: 'Dismiss / Resolve DLQ Job without Re-queueing',
        tags: ['Dead Letter Queue'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { notes: { type: 'string', example: 'Manual fix applied in upstream CRM' } },
              },
            },
          },
        },
        responses: { 200: { description: 'DLQ job marked resolved' } },
      },
    },
    '/api/workers': {
      get: {
        summary: 'List Registered Worker Nodes & Heartbeats',
        tags: ['Workers'],
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Worker nodes with CPU/memory telemetry' } },
      },
    },
    '/api/metrics/overview': {
      get: {
        summary: 'Real-Time System Overview & Error Telemetry',
        tags: ['Observability'],
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'System-wide counts, throughput rates, and failure categories' } },
      },
    },
    '/api/retry-policies': {
      get: {
        summary: 'List Available Retry Policies',
        tags: ['Retry Policies'],
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Retry policy templates' } },
      },
      post: {
        summary: 'Create Custom Retry Policy (Requires Management Access)',
        tags: ['Retry Policies'],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'strategy'],
                properties: {
                  name: { type: 'string', example: 'custom-exponential' },
                  strategy: { type: 'string', enum: ['FIXED', 'LINEAR', 'EXPONENTIAL'] },
                  maxAttempts: { type: 'integer', default: 3 },
                  initialDelayMs: { type: 'integer', default: 1000 },
                  maxDelayMs: { type: 'integer', default: 60000 },
                  backoffFactor: { type: 'number', default: 2.0 },
                  enableJitter: { type: 'boolean', default: true },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Retry policy created' } },
      },
    },
  },
};
