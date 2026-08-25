import dotenv from 'dotenv';
import { WorkerEnvSchema, WorkerEnv } from '@scheduler/shared';

// Load .env file
dotenv.config();

function loadAndValidateWorkerEnv(): WorkerEnv {
  const result = WorkerEnvSchema.safeParse(process.env);

  if (!result.success) {
    console.error('❌ Invalid Worker environment variables:');
    console.error(JSON.stringify(result.error.format(), null, 2));
    process.exit(1);
  }

  return result.data;
}

export const env = loadAndValidateWorkerEnv();
