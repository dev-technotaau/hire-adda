# Disaster Recovery Plan

## Overview

Hire Adda runs on **Render** (backend) + **Managed PostgreSQL** (Neon/Supabase/etc.) + **Managed OpenSearch** + **Cloudflare R2** (file storage). This document covers backup procedures, restore steps, and disaster recovery runbooks.

### Infrastructure

| Component                 | Provider                  | Backup Strategy                                                                      |
| ------------------------- | ------------------------- | ------------------------------------------------------------------------------------ |
| PostgreSQL                | In-cluster (`postgres-0`) | **Automated**: CronJob `db-backup` → `pg_dump` → private R2 bucket (daily 02:00 IST) |
| OpenSearch                | Managed service           | Provider handles snapshots (check provider dashboard)                                |
| Redis                     | Upstash/Cloud             | Ephemeral cache — no backup needed                                                   |
| Resumes & Files           | Cloudflare R2             | Provider-managed durability (11 nines)                                               |
| Avatars                   | Cloudinary                | Provider-managed redundancy                                                          |
| Firebase (RTDB/Firestore) | Google                    | Google-managed backups                                                               |

---

## Automated Backups

### How It Works

1. The Kubernetes CronJob `db-backup` (`infra/k8s/apps/cronjobs/db-backup.yaml`) runs daily at 02:00 on the server's clock (IST).
2. Its `pg-dump` step dumps the database and gzips it onto the `backups-pvc` volume.
3. Its `r2-upload` step uploads the file, at most 512 KB/s, to the **private** R2 bucket `hire-adda-velero-backups` at `backups/db/hire_adda_YYYYMMDD_HHMMSS.sql.gz`, then deletes copies there older than 30 days.
4. `redis-backup` (02:30 IST) does the same for Redis under `backups/redis/`, `opensearch-snapshot` (03:00 IST) snapshots OpenSearch to R2, and Velero backs up the cluster daily.

**Never put a backup in the app's own R2 bucket (`R2_BUCKET_NAME`):** `assets.hireadda.in` serves all of it publicly. Until 18 Dec 2026 an in-app BullMQ job (`db-backup`) wrote a full dump there every night, under names anyone could predict from the date. It was retired that day and its 35 copies deleted; `RETIRED_RECURRING_JOBS` (`backend/src/jobs/scheduler.queue.ts`) removes its schedule wherever it is still registered.

### Backup Status

`make backup-status` (on the server, or with its kubeconfig) shows each backup CronJob's last run and last success.

### Failure Alerts

A failed backup Job raises the Kubernetes job alerts of kube-prometheus-stack's default rules (such as `KubeJobFailed`) through Alertmanager.

---

## Manual Backup (From Local Machine)

For local/development backups or ad-hoc production backups from your machine:

```bash
# Create a local backup (requires pg_dump installed + DATABASE_URL in .env)
make backup-db

# Backups saved to: backend/backups/db/hire_adda_YYYYMMDD_HHMMSS.sql.gz
```

---

## Restore Procedures

### PostgreSQL Restore

**Option A: From local backup file**

```bash
# List available local backups
cd backend && bash scripts/db-restore.sh --list

# Restore (requires --confirm flag to prevent accidents)
make backup-db-restore FILE=backups/db/hire_adda_20260226_020000.sql.gz
```

**Option B: From R2 cloud backup**

```bash
# Download the backup from R2 first (via Cloudflare dashboard or CLI)
# Then restore:
cd backend && bash scripts/db-restore.sh /path/to/downloaded-backup.sql.gz --confirm
```

**After restore:**

```bash
cd backend && npx prisma generate   # Sync Prisma client
```

### OpenSearch Recovery

Since OpenSearch runs on a managed service, check your provider's snapshot/restore capabilities.

**Alternative: Full reindex from database** (always works)

```bash
cd backend && npx ts-node scripts/reindex-all.ts
```

This rebuilds all OpenSearch indexes from PostgreSQL data. Takes longer but doesn't need provider snapshots.

### Redis Recovery

Redis is ephemeral — just restart the service:

- BullMQ queues automatically recover pending jobs
- Cache rebuilds on first access (cache-aside pattern)
- WebAuthn challenges have short TTL and regenerate

---

## Disaster Scenarios

### Scenario 1: PostgreSQL Database Loss

1. **Identify** the most recent backup in `backups/db/` of the private R2 bucket `hire-adda-velero-backups` (via Cloudflare dashboard), or the newest file on `backups-pvc`
2. **Download** the backup file from R2
3. **Restore**: `bash scripts/db-restore.sh <backup.sql.gz> --confirm`
4. **Reindex**: `npx ts-node scripts/reindex-all.ts`
5. **Verify**: `curl https://your-api.onrender.com/health`

### Scenario 2: OpenSearch Index Corruption

1. Check managed provider for automatic snapshots
2. If unavailable: `npx ts-node scripts/reindex-all.ts`
3. Verify search: `GET /api/v1/search/autocomplete?q=react&type=all`

### Scenario 3: Render Service Down

1. Render auto-redeploys from Git. If persistent:
2. Check Render dashboard for service health
3. Redeploy manually from the Render dashboard
4. Data is safe (PostgreSQL on managed provider, files on R2 — not on Render)

### Scenario 4: Complete Rebuild

1. **Code**: `git clone` from GitHub
2. **Environment**: Restore env vars from secure storage (1Password, etc.)
3. **Deploy**: Push to Render (auto-deploys from main branch)
4. **Database**: Restore from R2 backup if database data is lost
5. **Search**: `npx ts-node scripts/reindex-all.ts`
6. **Verify**: `curl https://your-api.onrender.com/health/ready`

---

## Backup Cleanup

Old R2 backups are automatically cleaned weekly (Sunday 4AM UTC).

For local backups:

```bash
make backup-cleanup                              # Default retention (30 days)
cd backend && bash scripts/backup-cleanup.sh 7   # Custom: 7 days
cd backend && bash scripts/backup-cleanup.sh --dry-run  # Preview only
```

---

## Prisma Migrations

- **Baseline**: `prisma/migrations/0_init/migration.sql` captures the full schema
- **Mark as applied** (one-time, on existing database):
  ```bash
  cd backend && npx prisma migrate resolve --applied 0_init
  ```
- **Future changes**: Use `npx prisma migrate dev` instead of `db push`
- **Production**: Use `npx prisma migrate deploy`

---

## Environment Variables Backup

Store these securely (1Password, AWS Secrets Manager, Render env groups):

- `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`
- `COOKIE_SECRET`, `CSRF_SECRET`, `WEBHOOK_SECRET`
- `FIREBASE_SERVICE_ACCOUNT`
- All API keys (Cloudinary, R2, Twilio, Meta, Google Cloud)

---

## RPO / RTO Targets

| Metric                             | Target   | Current                   |
| ---------------------------------- | -------- | ------------------------- |
| **RPO** (Recovery Point Objective) | 24 hours | Daily backups at 2AM UTC  |
| **RTO** (Recovery Time Objective)  | 1 hour   | Restore from R2 + reindex |
| **Backup Storage**                 | 30 days  | R2 with auto-cleanup      |
