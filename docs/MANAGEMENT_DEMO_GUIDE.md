# Executive Management Demonstration Guide — Mobily Wholesale Intelligence Platform

## Purpose
A structured 10-minute walkthrough demonstrating the completed **Phases 0–8** platform to Mobily senior commercial, finance, and IT leadership.

## Ground Rules for Transparency
- **Fixed Source Operator:** Mobily, Saudi Arabia.
- **Default Reporting Currency:** `SAR` (multi-currency-ready).
- **Data Provenance Labels:** Always clearly distinguish:
  - **`SIMULATED`** — Saved commercial simulations stored in SQLite.
  - **`ACTUAL` / `IMPORTED`** — Records ingested via Excel/CSV staged import pipeline.
  - **`SAMPLE DEMO`** — Clearly labelled multi-month demonstration showcase data (used for executive trend, forecasting, and multi-operator optimisation demos until live Mobily APIs are connected).
- **No Fake Live Claims:** All external Mobily REST APIs and Enterprise SSO honestly report `NOT_CONFIGURED` until Mobily IT provisions endpoints and credentials.

## 10-Minute Walkthrough Script

1. **Authentication & Security Gate (1 min)**
   - Open `http://localhost:5000`.
   - On first run, complete **Initial Administrator Setup** (your own name, email, and strong password ≥10 chars — zero default passwords).
   - Point out the honest **SSO (Entra ID / Okta) — Not Configured** badge and HTTP-only cookie + CSRF protection.

2. **Executive Dashboard (1.5 min)**
   - Review the **6 KPI cards** (Incoming Mins, Outgoing Mins, Revenue, Wholesale Cost, Net Profit, Profit Margin).
   - Toggle **Saved Simulations** vs **Demo Showcase (Sample)** to showcase multi-month Revenue vs Cost trends, Waterfall Bridge, Sankey traffic flow, and Country/Operator profitability charts.

3. **Traffic & Revenue Analytics (1 min)**
   - Show interactive cross-filtering (Country, Operator, Period, Direction, Commercial Performance).
   - Demonstrate exact reconciliation with Executive Dashboard KPIs.

4. **Profitability Ranking & AI Commercial Intelligence (1.5 min)**
   - Open **Profitability Ranking** (margin vs net profit toggle, sorting, search).
   - Open **AI Intelligence** (transparent rule-based engine flagging loss-making routes, cross-subsidies, and rate-review opportunities — explicitly noting external LLM is not configured) + What-If panel.

5. **Forecasting & Commercial Opportunities (1 min)**
   - Show honest gating on `actual_records` (refuses to fabricate trends with `<3` historical months).
   - Switch to `demo_sample` (`3M`/`6M`/`12M`, Holt damped exponential smoothing, uncertainty band, 8 opportunity categories, CSV/Excel export).

6. **Optimisation Studio & Simulation Matrix (1.5 min)**
   - Open **Optimisation Studio** (`Demo · PAKISTAN` 3-operator corridor with loss-making Jazz).
   - Highlight the **`THEORETICAL COMMERCIAL SCENARIO — Advisory Only`** banner, ±shift cap slider, `100%` share check, binding constraint badges (`MIN`/`MAX`/`FREE`), **5×5 Rate Sensitivity Heatmap**, break-even cost increase %, and **`PROPOSED — NOT APPROVED`** governance hand-off.

7. **Data Integration & Quality Hub (1 min)**
   - Show the **Integration Hub** (3 active file/reference pipelines, 4 pending Mobily REST API contracts with env-key specs), **Staged Excel/CSV Import Wizard** (mapping, inline error fixing, `VERSION_HISTORY` non-destructive versioning), **Data Quality Dashboard**, and **Central Data Repository**.

8. **Commercial Approval Management, Audit Trail & Users (1 min)**
   - Submit a frozen snapshot from **Approval Management** (`v1`, SHA-256 hash).
   - Demonstrate **Separation of Duties** (cannot self-approve), **Changes Requested / Reject mandatory comment**, `v2` cloning while preserving `v1`, and **Approved** syncing into existing **Approval History**.
   - Show append-only **Audit Trail** diffs and **Users & Security** (5-role RBAC matrix).

9. **Production System Readiness (0.5 min)**
   - Open **Governance & Security → System Readiness** to review live runtime metrics, backup SHA-256 manifests, DB inventory, and honest Go-Live checklist (`PASS` / `WARN` / `PENDING`).
