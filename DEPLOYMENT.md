# Production Deployment Guide: Distributed Job Scheduler

This guide details the complete production deployment procedure for the **Distributed Job Scheduler** across managed cloud infrastructure.

---

## 1. Recommended Deployment Architecture

Because this platform requires **4 distinct services**:
1. **Managed PostgreSQL 16 Database**: Primary ACID datastore with `SELECT ... FOR UPDATE SKIP LOCKED` and advisory lock support.
2. **REST API Web Service (Port 4000)**: Stateless Express Gateway exposing Swagger UI (`/api/docs`), Health Check (`/api/health`), and WebSockets (`/ws`).
3. **Distributed Worker Daemon Service**: Long-running background Node.js process executing polling loops, heartbeat threads, and the stale worker reaper.
4. **React Operations Dashboard (Port 5173 / Static)**: React 18 Single-Page Application (SPA) with live telemetry.

### Recommended Platform: **Render (via `render.yaml` Blueprint)**
**Why Render?**
- **Native Multi-Service Blueprints**: Provisions PostgreSQL 16, the API Web Service, the Background Worker, and the React Frontend simultaneously from [`render.yaml`](render.yaml) in 1 click.
- **Zero In-Memory Broker Dependency**: Directly links the managed database connection string across both the API and Worker containers.
- **Automated Health Checks**: Continuously polls `/api/health` to guarantee zero-downtime rolling deploys.
- **Free Tier Compatible**: Fully deployable on Render's free tier without credit card requirements.

---

## 2. 1-Click Deployment Instructions (Render)

### Step 1: Push Repository to GitHub
Ensure your local repository is pushed to your personal GitHub account:
```bash
git remote add origin https://github.com/<your-username>/distributed-job-scheduler.git
git push -u origin main
```

### Step 2: Open Render Dashboard
1. Log in to [dashboard.render.com](https://dashboard.render.com/).
2. Click **New +** in the top navigation and select **Blueprint**.
3. Connect your GitHub repository: `<your-username>/distributed-job-scheduler`.

### Step 3: Apply Blueprint
Render will automatically detect [`render.yaml`](render.yaml) and display the 4 services to be provisioned:
- `scheduler-postgres` (PostgreSQL 16 Database)
- `scheduler-api` (Web Service)
- `scheduler-worker` (Background Worker Daemon)
- `scheduler-web` (Static Site / Dashboard)

Click **Apply**.

### Step 4: Seed Default Database Data
Once the database and API service are deployed:
1. Open the **`scheduler-api`** service in your Render dashboard.
2. Click **Shell** in the left sidebar to open a web terminal.
3. Run the Prisma seed command:
   ```bash
   npm run prisma:seed
   ```
   *(This creates the default Admin, Developer, and Viewer users with pre-configured queues and retry policies).*

---

## 3. Public Deployed URLs

Once deployed on Render, your services will be publicly accessible at:

| Service | Public URL Pattern | Purpose |
| :--- | :--- | :--- |
| **Frontend Operations Dashboard** | `https://scheduler-web-<hash>.onrender.com` | Live React 18 Operations Console |
| **Backend REST API Gateway** | `https://scheduler-api-<hash>.onrender.com` | API Base URL & Endpoints |
| **Interactive Swagger UI Portal** | `https://scheduler-api-<hash>.onrender.com/api/docs` | OpenAPI 3.0 Documentation |
| **Cluster Health Diagnostics** | `https://scheduler-api-<hash>.onrender.com/api/health` | Live DB & Worker Health Ping |

---

## 4. Alternative Deployment: Railway

If deploying via [Railway.app](https://railway.app/):
1. Create a new project and select **Provision PostgreSQL**.
2. Click **New +** $\to$ **GitHub Repo** $\to$ select your repository.
3. In service settings, configure **Root Directory** as `/` and set:
   - Build Command: `npm ci && npm run prisma:generate && npm run build`
   - Start Command: `npm run prisma:migrate && node apps/api/dist/index.js`
4. Set Environment Variables:
   - `DATABASE_URL`: `${{Postgres.DATABASE_URL}}`
   - `JWT_SECRET`: `super-secret-jwt-key-for-distributed-scheduler-32chars`
   - `CORS_ORIGIN`: `*`
   - `NODE_ENV`: `production`
5. Duplicate the service for the Worker daemon with Start Command: `node apps/worker/dist/index.js`.

---

## 5. Alternative Deployment: Docker Compose (Self-Hosted VPS / EC2)

To deploy on an AWS EC2, DigitalOcean Droplet, or dedicated Linux VPS:
```bash
# 1. Clone repository
git clone https://github.com/<your-username>/distributed-job-scheduler.git
cd distributed-job-scheduler

# 2. Copy environment template
cp .env.example .env

# 3. Start full production stack
docker compose up -d --build

# 4. Run database seed
docker compose exec api npm run prisma:seed
```

---

## 6. Post-Deployment Verification Checklist

Follow this exact test sequence on your live deployed frontend URL:

1. **Access Frontend**: Open `https://scheduler-web-<hash>.onrender.com`.
2. **Authenticate**: Log in with seed credentials:
   - Email: `admin@acme.dev`
   - Password: `password123`
3. **Verify Health Endpoint**: Open `https://scheduler-api-<hash>.onrender.com/api/health` and confirm `status: "healthy"` and `database: { status: "up" }`.
4. **Create Immediate Job**:
   - Navigate to **Jobs** $\to$ Click **Create Job**.
   - Queue: `default`, Priority: `80`, Payload: `{"batchId": "prod_101"}`.
   - Confirm status transitions: `QUEUED` $\to$ `CLAIMED` $\to$ `RUNNING` $\to$ `COMPLETED`.
5. **Verify Worker Heartbeat**:
   - Navigate to **Workers Console**.
   - Confirm your worker node displays `Status: ACTIVE` with live CPU/RAM metrics.
6. **Trigger Dead Letter Queue (DLQ)**:
   - Ingest a job targeting handler `fail`.
   - Watch the job transition through retries: `RETRY_WAITING` $\to$ `DEAD_LETTER`.
   - Navigate to **Dead Letter Queue** and click **Replay** to verify re-queueing to `QUEUED`.
