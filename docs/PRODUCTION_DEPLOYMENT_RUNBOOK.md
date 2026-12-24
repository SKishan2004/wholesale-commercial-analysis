# Production Deployment Runbook — Mobily Wholesale Commercial Analysis Platform

> **Honesty notice:** This runbook prepares the platform for production IT/DevOps deployment. No external cloud environment, PostgreSQL server, SSO identity provider, or live Mobily REST feed is connected yet.

## 1. Architecture Overview
- **Frontend:** React 18 + Vite 5 + Tailwind CSS + ECharts 5.5 (served statically by Express in production, split into `react-vendor`, `echarts`, `icons`, and app chunks).
- **Backend:** Node.js 20 + Express 4 + Prisma 5 + Decimal.js (port `5000`, non-root container user `appuser`).
- **Database:** SQLite (`dev.db`) for single-node local demos; PostgreSQL 16 (`server/prisma/schema.postgresql.prisma`) for multi-user production concurrency.
- **Health Probes:**
  - Liveness: `GET /api/health/live` (`200` if process alive)
  - Readiness: `GET /api/health/ready` (`200` if DB reachable, `503` otherwise)
  - Detailed admin diagnostics: `GET /api/admin/system-readiness` (requires `ADMINISTRATOR` / `security:manage`)

## 2. Pre-Deployment Checklist
1. **Secrets Manager:** Populate all values from `server/.env.production.example` in your vault (never commit `.env.production`).
2. **TLS & Cookies:** Place Nginx (`deploy/nginx.conf.example`) or an enterprise load balancer in front of port `5000`, terminate TLS 1.2/1.3, and set `COOKIE_SECURE=true`.
3. **CORS Allowlist:** Set `CORS_ORIGIN=https://<approved-domain>` if the frontend is hosted on a separate origin.
4. **Calculation Engine Audit:** Review `docs/CALCULATION_ENGINE_AUDIT.md` (items C1–C8) with Mobily Finance before cutting over commercial sign-off.
5. **SSO Activation (Optional):** Obtain Microsoft Entra ID / Okta / OIDC issuer URL, tenant ID, client ID/secret, and redirect URI from Mobily IAM.
6. **External Feeds (Optional):** Provision `TRAFFIC_API_*`, `RATE_API_*`, `BILLING_API_*`, `REVENUE_COST_API_*` only after Mobily IT/BSS signs off API payload schemas.

## 3. Container Deployment (Docker Compose)
```bash
cp server/.env.production.example server/.env.production
# Fill POSTGRES_PASSWORD and vault secrets inside server/.env.production
docker compose up -d --build
```
Verify readiness:
```bash
curl -fsS http://127.0.0.1:5000/api/health/ready
```

## 4. Zero-Data-Loss SQLite → PostgreSQL Migration
1. Back up current SQLite DB and verify SHA-256:
   ```bash
   npm run backup:db
   npm run verify:backup
   ```
2. Export all 22 Prisma tables to lossless JSON:
   ```bash
   npm run export:pg
   ```
3. Push PostgreSQL schema onto the target database (preserving `schema.prisma` for local dev):
   ```bash
   cd server
   npx prisma db push --schema=prisma/schema.postgresql.prisma
   ```
4. Load the exported JSON snapshot into PostgreSQL inside a transaction, verify exact row counts match the `counts` object inside `postgres-export-*.json`, and switch `DATABASE_URL` to PostgreSQL.
5. Keep the verified SQLite backup archived in immutable object storage until post-cutover sign-off completes.

## 5. Automated Backups & Disaster Recovery
- Daily cron / scheduler task:
  - SQLite demo node: `npm run backup:db && npm run verify:backup`
  - PostgreSQL prod: `pg_dump -Fc "$DATABASE_URL" > mobily_ws_$(date +%F).dump` + offsite retention (minimum 30 days) + quarterly restore drill.
- To verify the latest SQLite backup manifest at any time:
  ```bash
  npm run verify:backup
  ```

## 6. Scaling Notes for Multi-Instance Deployments
- Replace the in-memory sliding-window rate limiter (`server/src/security/securityMiddleware.ts`) with Redis before running >1 replica.
- Move in-memory staged import sessions (`stagedImportService.ts`) to shared object storage + database staging table.
- Run the sync scheduler (`startSyncScheduler()`) on a single dedicated worker replica or job queue.

## 7. Rollback Procedure
1. Keep previous Docker image tag pinned (e.g., `mobily-wholesale:prev`).
2. Restore the previous verified DB snapshot / backup if a schema change fails.
3. Restart container with the pinned tag and confirm `GET /api/health/ready` returns `{"status":"ready"}`.
