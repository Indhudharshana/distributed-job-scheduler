import { prisma } from './client.js';

export interface DatabaseHealthResult {
  status: 'up' | 'down';
  latencyMs: number;
  error?: string;
}

export async function checkDatabaseHealth(): Promise<DatabaseHealthResult> {
  const start = performance.now();
  try {
    await prisma.user.findFirst({ select: { id: true } });
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    return {
      status: 'up',
      latencyMs,
    };
  } catch (error: unknown) {
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    const errorMessage = error instanceof Error ? error.message : 'Database connection error';
    return {
      status: 'down',
      latencyMs,
      error: errorMessage,
    };
  }
}
