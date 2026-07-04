# 🏥 Healthcare RCM Command Center

A live Revenue Cycle Management dashboard that tracks claims, denials, collections, and AR aging in real time — built with PostgreSQL, Node.js, and Chart.js, with automated ETL and AI-powered denial alerts.

🔗 **Live Dashboard:** [dashboard.sreeniverse.com/dashboard](https://dashboard.sreeniverse.com/dashboard)
🔗 **Provider Performance:** [dashboard.sreeniverse.com/providers](https://dashboard.sreeniverse.com/providers)

---

## 📊 What It Does

Healthcare Revenue Cycle Management teams need constant visibility into claims, denials, and cash flow — but this data usually sits scattered across billing systems with no live view. This project solves that with:

- A **PostgreSQL** database tracking patients, providers, claims, denials, and payments
- A **Node.js/Express REST API** exposing 5 endpoints for KPIs, AR aging, denial analytics, revenue trends, and claims data
- Two live **Chart.js dashboards** — a main KPI dashboard and a provider performance page
- An **n8n automation workflow** that refreshes AR aging data every midnight
- A **Groq AI (Llama 3.1)** powered daily report that analyzes denial trends and emails root-cause insights — automatically flagging an alert if the denial rate crosses 20%

---

## 🧱 Tech Stack

| Layer | Technology |
|-------|-----------|
| Database | PostgreSQL 18 (`rcm` schema — 6 tables, 5 indexes) |
| Backend | Node.js + Express |
| Frontend | HTML + Chart.js |
| Automation | n8n (self-hosted) |
| AI | Groq API — Llama 3.1-8b-instant |
| Email | Nodemailer + Gmail App Password |
| Deployment | Contabo VPS, PM2, Nginx, Certbot SSL |

---

## 🗂️ Database Schema

```
rcm.patients   — patient demographics & insurance info
rcm.providers  — provider details & specialty
rcm.claims     — core claims table (billed/allowed/paid amounts, status)
rcm.denials    — denial records linked to claims (category, appeal status)
rcm.payments   — payment records with ERA numbers
rcm.ar_aging   — AR aging buckets (0-30, 31-60, 61-90, 91-120, 120+ days)
```

---

## 🔌 API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /health` | Health check |
| `GET /api/rcm/kpi` | 8 core KPIs — claims, billed, collected, denial rate, first-pass rate |
| `GET /api/rcm/aging` | AR aging buckets by payer |
| `GET /api/rcm/denials` | Denial breakdown by category with appeal success rate |
| `GET /api/rcm/revenue` | Monthly billed vs collected trend |
| `GET /api/rcm/claims` | Filterable claims list (by status, payer) |
| `GET /dashboard` | Main KPI dashboard (HTML) |
| `GET /providers` | Provider performance page (HTML) |

---

## 🤖 Automation

**n8n ETL Workflow** — runs every midnight:
`Midnight Cron → Refresh AR Aging → Compute KPI Snapshot → Log Success`

**Daily AI Alert** (`rcm-alerts.js`) — runs daily at 8 AM:
1. Pulls live KPI + denial data from PostgreSQL
2. Sends it to Groq AI for a 3-point analysis (biggest risk, root cause, recommended action)
3. Emails an HTML report — 🚨 **ALERT** subject if denial rate > 20%, else ✅ **Daily Report**

---

## 📈 Key Metrics (Sample Data)

- Total Claims: **50**
- Total Billed: **$92,660**
- Total Collected: **$43,376**
- Outstanding AR: **$49,284**
- Net Collection Rate: **46.81%**
- Denial Rate: **16%**
- First Pass Rate: **70%**

---

## 🚀 Setup

```bash
git clone https://github.com/Sreeni1023/rcm-command-center.git
cd rcm-command-center
npm install
cp .env.example .env   # add your DB, Groq, and Gmail credentials
node server.js
```

---

## 👤 Author

**Sreenivasulu Dandiga (DSY)**
Healthcare Operations + AI Automation Specialist
Project #3 of the Sreeniverse portfolio series

© 2026 Sreeniverse
