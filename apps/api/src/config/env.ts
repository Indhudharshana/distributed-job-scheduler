import dotenv from 'dotenv';
import { ApiEnvSchema, ApiEnv } from '@scheduler/shared';

// Load .env file
dotenv.config();

function loadAndValidateEnv(): ApiEnv {
  const result = ApiEnvSchema.safeParse(process.env);

  if (!result.success) {
    console.error('❌ Invalid API environment variables:');
    console.error(JSON.stringify(result.error.format(), null, 2));
    process.exit(1);
  }

  return result.data;
}

export const env = loadAndValidateEnv();
