import EmbeddedPostgres from 'embedded-postgres';
import path from 'node:path';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const dataDir = path.resolve(process.cwd(), '.postgres-data');

console.log('Starting Embedded PostgreSQL on localhost:5432...');
console.log('Data directory:', dataDir);

const pg = new EmbeddedPostgres({
  port: 5432,
  user: 'postgres',
  password: 'postgres',
  database: 'job_scheduler',
  persistent: true,
  dataDir,
});

async function main() {
  try {
    if (!fs.existsSync(dataDir)) {
      console.log('Initialising PostgreSQL cluster data directory...');
      await pg.initialise();
    }
    
    console.log('Starting PostgreSQL service...');
    await pg.start();
    console.log('✅ PostgreSQL is RUNNING on port 5432');

    try {
      console.log('Ensuring job_scheduler database exists...');
      await pg.createDatabase('job_scheduler');
    } catch (e) {
      // Database might already exist
    }

    console.log('Applying database schema via prisma migrate deploy...');
    execSync('npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma', {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: 'postgresql://postgres:password@localhost:5432/job_scheduler?schema=public',
      },
    });

    console.log('Running database seed...');
    execSync('npx tsx packages/database/src/seed.ts', {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: 'postgresql://postgres:password@localhost:5432/job_scheduler?schema=public',
      },
    });

    console.log('🎉 Local PostgreSQL Engine is ready and accepting connections on port 5432!');
  } catch (err) {
    console.error('Error starting PostgreSQL:', err);
    process.exit(1);
  }
}

main();
