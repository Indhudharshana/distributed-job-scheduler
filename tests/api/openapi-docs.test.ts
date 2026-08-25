import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';

describe('Phase 16: OpenAPI Specification & Swagger UI Integration', () => {
  const app = createApp();

  it('GET /api/openapi.json should return valid OpenAPI 3.0.3 specification object', async () => {
    const response = await request(app).get('/api/openapi.json');

    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe('3.0.3');
    expect(response.body.info.title).toBe('Distributed Job Scheduler API');
    expect(response.body.paths).toBeDefined();

    // Verify all primary resource paths exist in specification
    expect(response.body.paths['/api/auth/login']).toBeDefined();
    expect(response.body.paths['/api/projects']).toBeDefined();
    expect(response.body.paths['/api/queues/{queueId}/jobs']).toBeDefined();
    expect(response.body.paths['/api/dead-letter']).toBeDefined();
    expect(response.body.paths['/api/metrics/overview']).toBeDefined();
    expect(response.body.paths['/api/workers']).toBeDefined();
  });

  it('GET /api/docs/ should serve interactive Swagger UI HTML', async () => {
    const response = await request(app).get('/api/docs/');

    expect(response.status).toBe(200);
    expect(response.text).toContain('swagger-ui');
  });

  it('GET / root welcome endpoint should link to documentation and openapi specification', async () => {
    const response = await request(app).get('/');

    expect(response.status).toBe(200);
    expect(response.body.data.documentation).toBe('/api/docs');
    expect(response.body.data.openapi).toBe('/api/openapi.json');
  });
});
