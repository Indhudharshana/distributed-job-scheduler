import {
  ApiResponse,
  UserDTO,
  OrganizationDTO,
  ProjectDTO,
  QueueDTO,
  QueueStatsDTO,
  JobDTO,
  JobExecutionDTO,
  JobLogDTO,
  JobRetryDTO,
  DeadLetterJobDTO,
  ScheduledJobDTO,
  WorkerDTO,
  RetryPolicyDTO,
  SystemMetricsDTO,
  HealthCheckResponse,
  CreateImmediateJobInput,
  CreateDelayedJobInput,
  CreateScheduledTimeJobInput,
  CreateRecurringJobInput,
  CreateBatchJobsInput,
  CreateQueueInput,
  CreateProjectInput,
  CreateRetryPolicyInput,
} from '@scheduler/shared';

const API_BASE = ((import.meta as any).env?.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || '/api';

export class ApiError extends Error {
  public code: string;
  public details?: unknown;
  public status: number;

  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = localStorage.getItem('scheduler_jwt_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'x-request-id': `web_${Math.random().toString(36).substring(2, 10)}`,
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch (netErr: any) {
    throw new ApiError(
      `Cannot connect to API server at ${API_BASE}. Please ensure the backend server is running on port 4000.`,
      'NETWORK_DISCONNECTED',
      0,
    );
  }

  const contentType = response.headers.get('content-type') || '';
  let body: ApiResponse<T>;

  if (contentType.includes('application/json')) {
    try {
      body = await response.json();
    } catch {
      throw new ApiError(
        'Server returned invalid JSON response format',
        'MALFORMED_JSON',
        response.status,
      );
    }
  } else {
    // Non-JSON response (e.g. 502/504 gateway proxy error or HTML 404 from Vite)
    const text = await response.text().catch(() => '');
    if (!response.ok) {
      if (response.status === 502 || response.status === 504 || response.status === 503) {
        throw new ApiError(
          `API Gateway unreachable (${response.status}). Please verify that the backend API server is running on port 4000.`,
          'GATEWAY_ERROR',
          response.status,
        );
      }
      throw new ApiError(
        `Server returned error (HTTP ${response.status}): ${text.slice(0, 120)}`,
        'HTTP_ERROR',
        response.status,
      );
    }
    throw new ApiError(
      'Server returned non-JSON response. Expected application/json from backend.',
      'INVALID_CONTENT_TYPE',
      response.status,
    );
  }

  if (!response.ok || !body.success) {
    throw new ApiError(
      body.error?.message || `HTTP ${response.status} error`,
      body.error?.code || 'UNKNOWN_ERROR',
      response.status,
      body.error?.details,
    );
  }

  return body.data as T;
}

export const api = {
  // Authentication
  auth: {
    login: (credentials: { email: string; password: string }) =>
      request<{ token: string; user: UserDTO; organization: OrganizationDTO }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      }),
    register: (data: { email: string; password: string; fullName: string; organizationName: string }) =>
      request<{ token: string; user: UserDTO; organization: OrganizationDTO }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    getMe: () =>
      request<{ user: UserDTO; organization: OrganizationDTO }>('/auth/me'),
  },

  // System Metrics
  metrics: {
    getOverview: () => request<SystemMetricsDTO>('/metrics/overview'),
  },

  // Projects
  projects: {
    list: () => request<ProjectDTO[]>('/projects'),
    get: (id: string) => request<ProjectDTO & { queues: QueueDTO[] }>(`/projects/${id}`),
    create: (data: CreateProjectInput) =>
      request<ProjectDTO>('/projects', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<{ id: string }>(`/projects/${id}`, { method: 'DELETE' }),
  },

  // Queues
  queues: {
    listByProject: (projectId: string) =>
      request<QueueDTO[]>(`/projects/${projectId}/queues`),
    get: (queueId: string) => request<QueueDTO>(`/queues/${queueId}`),
    create: (projectId: string, data: CreateQueueInput) =>
      request<QueueDTO>(`/projects/${projectId}/queues`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    pause: (queueId: string) =>
      request<QueueDTO>(`/queues/${queueId}/pause`, { method: 'POST' }),
    resume: (queueId: string) =>
      request<QueueDTO>(`/queues/${queueId}/resume`, { method: 'POST' }),
    getStats: (queueId: string) =>
      request<QueueStatsDTO>(`/queues/${queueId}/stats`),
    delete: (queueId: string) =>
      request<{ id: string }>(`/queues/${queueId}`, { method: 'DELETE' }),
  },

  // Jobs
  jobs: {
    list: (params: Record<string, any> = {}) => {
      const search = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') {
          search.append(k, String(v));
        }
      });
      const q = search.toString();
      return request<JobDTO[]>(`/jobs${q ? `?${q}` : ''}`);
    },
    get: (jobId: string) =>
      request<JobDTO & { executions: JobExecutionDTO[]; retries: JobRetryDTO[]; logs: JobLogDTO[] }>(
        `/jobs/${jobId}`,
      ),
    getExecutions: (jobId: string) =>
      request<JobExecutionDTO[]>(`/jobs/${jobId}/executions`),
    getLogs: (jobId: string, level?: string) =>
      request<JobLogDTO[]>(`/jobs/${jobId}/logs${level ? `?level=${level}` : ''}`),
    getRetries: (jobId: string) =>
      request<JobRetryDTO[]>(`/jobs/${jobId}/retries`),
    createImmediate: (queueId: string, data: CreateImmediateJobInput) =>
      request<JobDTO>(`/queues/${queueId}/jobs`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    createDelayed: (queueId: string, data: CreateDelayedJobInput) =>
      request<JobDTO>(`/queues/${queueId}/jobs/delayed`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    createScheduled: (queueId: string, data: CreateScheduledTimeJobInput) =>
      request<JobDTO>(`/queues/${queueId}/jobs/scheduled`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    createRecurring: (queueId: string, data: CreateRecurringJobInput) =>
      request<ScheduledJobDTO>(`/queues/${queueId}/jobs/recurring`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    createBatch: (queueId: string, data: CreateBatchJobsInput) =>
      request<{ batch: { id: string }; jobsCount: number }>(`/queues/${queueId}/jobs/batch`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    cancel: (jobId: string) =>
      request<JobDTO>(`/jobs/${jobId}/cancel`, { method: 'POST' }),
    retry: (jobId: string) =>
      request<JobDTO>(`/jobs/${jobId}/retry`, { method: 'POST' }),
  },

  // Dead Letter Queue
  deadLetter: {
    list: (params: { queueId?: string; isResolved?: boolean; page?: number; limit?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.queueId) search.append('queueId', params.queueId);
      if (params.isResolved !== undefined) search.append('isResolved', String(params.isResolved));
      if (params.page) search.append('page', String(params.page));
      if (params.limit) search.append('limit', String(params.limit));
      const q = search.toString();
      return request<DeadLetterJobDTO[]>(`/dead-letter${q ? `?${q}` : ''}`);
    },
    get: (id: string) =>
      request<DeadLetterJobDTO & { job: JobDTO; executions: JobExecutionDTO[]; retries: JobRetryDTO[] }>(
        `/dead-letter/${id}`,
      ),
    retry: (id: string) =>
      request<{ success: boolean; job: JobDTO }>(`/dead-letter/${id}/retry`, { method: 'POST' }),
    resolve: (id: string, notes?: string) =>
      request<{ success: boolean; deadLetterJob: DeadLetterJobDTO }>(`/dead-letter/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ notes }),
      }),
  },

  // Workers
  workers: {
    list: () =>
      request<
        Array<
          WorkerDTO & {
            rawStatus: string;
            lastHeartbeat: {
              timestamp: string;
              memoryUsageBytes: number | null;
              cpuUsagePercent: number;
            } | null;
          }
        >
      >('/workers'),
  },

  // Retry Policies
  retryPolicies: {
    list: () => request<RetryPolicyDTO[]>('/retry-policies'),
    create: (data: CreateRetryPolicyInput & { projectId?: string }) =>
      request<RetryPolicyDTO>('/retry-policies', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },

  // System Health
  health: {
    get: () => request<HealthCheckResponse>('/health'),
  },
};
