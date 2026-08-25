import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';

describe('API Gateway Foundation & Health Endpoints', () => {
  const app = createApp();

  it('should return 200 on root endpoint with service metadata', async () => {
    const response = await request(app).get('/');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.service).toBe('Distributed Job Scheduler API');
    expect(response.body.meta.requestId).toBeDefined();
    expect(response.headers['x-request-id']).toBeDefined();
  });

  it('should respond to GET /api/health/live with status alive', async () => {
    const response = await request(app).get('/api/health/live');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('alive');
    expect(response.body.data.uptime).toBeTypeOf('number');
  });

  it('should preserve incoming x-request-id header across responses', async () => {
    const customReqId = 'req_custom_trace_987654321';
    const response = await request(app)
      .get('/api/health/live')
      .set('x-request-id', customReqId);

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBe(customReqId);
    expect(response.body.meta.requestId).toBe(customReqId);
  });

  it('should return standardized 404 response for non-existent routes', async () => {
    const response = await request(app).get('/api/non-existent-route-path');

    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.message).toContain('Route GET /api/non-existent-route-path');
    expect(response.body.meta.requestId).toBeDefined();
    expect(response.body.meta.timestamp).toBeDefined();
  });
});
