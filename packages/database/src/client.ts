import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { createLogger } from '@scheduler/shared';

const logger = createLogger({ name: 'database' });

declare global {
  // eslint-disable-next-line no-var
  var prismaClientGlobal: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var pgPoolGlobal: pg.Pool | undefined;
}

export function getPrismaClient(): PrismaClient {
  if (global.prismaClientGlobal) {
    return global.prismaClientGlobal;
  }

  const connectionString = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/job_scheduler?schema=public';
  const pool = new pg.Pool({ connectionString });
  global.pgPoolGlobal = pool;
  const adapter = new PrismaPg(pool);

  const client = new PrismaClient({
    adapter,
    log: process.env.LOG_LEVEL === 'debug' ? ['query', 'info', 'warn', 'error'] : ['warn', 'error'],
  });

  global.prismaClientGlobal = client;
  return client;
}

export const prisma = getPrismaClient();

export async function disconnectPrisma(): Promise<void> {
  try {
    await prisma.$disconnect();
    if (global.pgPoolGlobal) {
      await global.pgPoolGlobal.end();
    }
    logger.info('Prisma disconnected successfully');
  } catch (error) {
    logger.error({ error }, 'Error disconnecting Prisma');
  }
}
