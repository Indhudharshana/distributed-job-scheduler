import { newDb } from 'pg-mem';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcrypt';

console.log('Initializing in-memory PostgreSQL engine...');
const db = newDb({
  autoCreateForeignKeyIndices: true,
  noAstCoverageCheck: true,
});

// Register functions
db.public.registerFunction({
  name: 'version',
  args: [],
  returns: db.public.getType('text'),
  implementation: () => 'PostgreSQL 16.0 (pg-mem)',
});

db.public.registerFunction({
  name: 'current_database',
  args: [],
  returns: db.public.getType('text'),
  implementation: () => 'job_scheduler',
});

// Load migration SQL
const migrationPath = path.resolve(
  process.cwd(),
  'packages/database/prisma/migrations/20260821000000_init/migration.sql'
);

const migrationSql = fs.readFileSync(migrationPath, 'utf8');

console.log('Applying database migration schema...');
try {
  db.public.none(migrationSql);
  console.log('✅ Schema migration applied successfully');
} catch (err) {
  console.error('Migration error:', err.message);
}

// Seed the database
console.log('Seeding database with default admin user & demo entities...');
async function seedDatabase() {
  const passwordHash = await bcrypt.hash('password123', 10);
  const now = new Date();

  try {
    // 1. User
    db.public.none(`
      INSERT INTO "User" ("id", "email", "passwordHash", "fullName", "role", "createdAt", "updatedAt")
      VALUES ('user_admin_01', 'admin@acme.dev', '${passwordHash}', 'Sarah Chen (Platform Architect)', 'ADMIN', NOW(), NOW())
      ON CONFLICT ("email") DO NOTHING;
    `);

    db.public.none(`
      INSERT INTO "User" ("id", "email", "passwordHash", "fullName", "role", "createdAt", "updatedAt")
      VALUES ('user_dev_01', 'developer@acme.dev', '${passwordHash}', 'Alex Miller (Senior Engineer)', 'DEVELOPER', NOW(), NOW())
      ON CONFLICT ("email") DO NOTHING;
    `);

    // 2. Organization
    db.public.none(`
      INSERT INTO "Organization" ("id", "name", "slug", "createdAt", "updatedAt")
      VALUES ('org_acme_01', 'Acme Engineering Corp', 'acme-engineering-corp', NOW(), NOW())
      ON CONFLICT ("slug") DO NOTHING;
    `);

    // 3. OrganizationMember
    db.public.none(`
      INSERT INTO "OrganizationMember" ("id", "organizationId", "userId", "role", "createdAt", "updatedAt")
      VALUES ('mem_01', 'org_acme_01', 'user_admin_01', 'ADMIN', NOW(), NOW())
      ON CONFLICT ("organizationId", "userId") DO NOTHING;
    `);

    // 4. Project
    db.public.none(`
      INSERT INTO "Project" ("id", "organizationId", "name", "slug", "description", "createdAt", "updatedAt")
      VALUES ('proj_infra_01', 'org_acme_01', 'Infrastructure & Core Engine', 'infra-core-engine', 'Distributed job scheduling workspace', NOW(), NOW())
      ON CONFLICT ("organizationId", "slug") DO NOTHING;
    `);

    // 5. RetryPolicy
    db.public.none(`
      INSERT INTO "RetryPolicy" ("id", "projectId", "name", "strategy", "maxAttempts", "initialDelayMs", "maxDelayMs", "backoffFactor", "enableJitter", "createdAt", "updatedAt")
      VALUES ('policy_exp_01', 'proj_infra_01', 'exponential-standard', 'EXPONENTIAL', 3, 1000, 60000, 2.0, true, NOW(), NOW())
      ON CONFLICT ("id") DO NOTHING;
    `);

    // 6. Queue
    db.public.none(`
      INSERT INTO "Queue" ("id", "projectId", "name", "description", "priority", "concurrencyLimit", "isPaused", "retryPolicyId", "createdAt", "updatedAt")
      VALUES ('queue_crit_01', 'proj_infra_01', 'critical-tasks', 'High-priority transactional tasks', 90, 15, false, 'policy_exp_01', NOW(), NOW())
      ON CONFLICT ("projectId", "name") DO NOTHING;
    `);

    db.public.none(`
      INSERT INTO "Queue" ("id", "projectId", "name", "description", "priority", "concurrencyLimit", "isPaused", "retryPolicyId", "createdAt", "updatedAt")
      VALUES ('queue_default_01', 'proj_infra_01', 'default', 'General purpose tasks', 50, 10, false, 'policy_exp_01', NOW(), NOW())
      ON CONFLICT ("projectId", "name") DO NOTHING;
    `);

    // 7. Worker
    db.public.none(`
      INSERT INTO "Worker" ("id", "hostname", "processId", "status", "concurrencyLimit", "activeJobsCount", "createdAt", "updatedAt", "lastHeartbeatAt")
      VALUES ('worker-alpha-01', 'node-us-east-1', 10452, 'ACTIVE', 10, 0, NOW(), NOW(), NOW())
      ON CONFLICT ("id") DO NOTHING;
    `);

    console.log('✅ Seed completed: admin@acme.dev / password123 is ready!');
  } catch (seedErr) {
    console.error('Seed error:', seedErr);
  }
}

await seedDatabase();

// Start TCP wire server
console.log('Binding PostgreSQL TCP Wire Server on port 5432...');
const serverResult = await db.adapters.bindServer({
  port: 5432,
  host: '0.0.0.0',
});

console.log(`🚀 PostgreSQL TCP Wire Server is LISTENING on ${serverResult.connectionSettings.host}:${serverResult.connectionSettings.port}`);

// Keep process running
setInterval(() => {}, 10000);
