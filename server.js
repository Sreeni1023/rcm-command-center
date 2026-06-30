const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

app.get('/health', (req, res) => {
  res.json({ status: 'RCM API running', time: new Date() });
});

app.get('/dashboard', (req, res) => {
  res.sendFile('dashboard.html', { root: '/root/rcm-api' });
});

app.get('/providers', (req, res) => {
  res.sendFile('providers.html', { root: '/root/rcm-api' });
});

app.get('/api/rcm/kpi', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        COUNT(*) AS total_claims,
        SUM(billed_amount) AS total_billed,
        SUM(paid_amount) AS total_collected,
        SUM(billed_amount - paid_amount) AS total_outstanding,
        ROUND(SUM(paid_amount)/NULLIF(SUM(billed_amount),0)*100,2) AS net_collection_rate,
        COUNT(*) FILTER (WHERE claim_status='denied') AS total_denials,
        ROUND(COUNT(*) FILTER (WHERE claim_status='denied')::NUMERIC/NULLIF(COUNT(*),0)*100,2) AS denial_rate,
        ROUND(COUNT(*) FILTER (WHERE claim_status='paid')::NUMERIC/NULLIF(COUNT(*),0)*100,2) AS first_pass_rate,
        COUNT(*) FILTER (WHERE claim_status='pending') AS pending_claims,
        COUNT(*) FILTER (WHERE claim_status='appealed') AS appealed_claims
      FROM rcm.claims
    `);
    res.json({ success: true, data: r.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rcm/aging', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        CASE
          WHEN (CURRENT_DATE - submission_date) BETWEEN 0 AND 30 THEN '0-30 days'
          WHEN (CURRENT_DATE - submission_date) BETWEEN 31 AND 60 THEN '31-60 days'
          WHEN (CURRENT_DATE - submission_date) BETWEEN 61 AND 90 THEN '61-90 days'
          WHEN (CURRENT_DATE - submission_date) BETWEEN 91 AND 120 THEN '91-120 days'
          ELSE '120+ days'
        END AS aging_bucket,
        COUNT(*) AS claim_count,
        SUM(billed_amount - paid_amount) AS outstanding_amount,
        payer_name
      FROM rcm.claims
      WHERE claim_status NOT IN ('paid', 'closed')
      GROUP BY aging_bucket, payer_name
      ORDER BY aging_bucket
    `);
    res.json({ success: true, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rcm/denials', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        d.denial_category,
        COUNT(*) AS denial_count,
        SUM(c.billed_amount) AS denied_amount,
        COUNT(*) FILTER (WHERE d.appeal_status='appeal_won') AS appeals_won,
        SUM(d.recovered_amount) AS total_recovered,
        ROUND(COUNT(*) FILTER (WHERE d.appeal_status='appeal_won')::NUMERIC/NULLIF(COUNT(*),0)*100,2) AS appeal_success_rate
      FROM rcm.denials d
      JOIN rcm.claims c ON d.claim_id = c.claim_id
      GROUP BY d.denial_category
      ORDER BY denial_count DESC
    `);
    res.json({ success: true, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rcm/revenue', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        TO_CHAR(DATE_TRUNC('month', service_date), 'Mon YYYY') AS month,
        COUNT(*) AS claim_count,
        SUM(billed_amount) AS billed,
        SUM(paid_amount) AS collected,
        SUM(billed_amount - paid_amount) AS outstanding,
        ROUND(SUM(paid_amount)/NULLIF(SUM(billed_amount),0)*100,2) AS collection_rate
      FROM rcm.claims
      GROUP BY DATE_TRUNC('month', service_date)
      ORDER BY DATE_TRUNC('month', service_date)
    `);
    res.json({ success: true, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rcm/claims', async (req, res) => {
  try {
    const { status, payer } = req.query;
    let query = `
      SELECT
        c.claim_number,
        p.patient_name,
        pr.provider_name,
        c.service_date,
        c.payer_name,
        c.claim_status,
        c.billed_amount,
        c.paid_amount,
        c.billed_amount - c.paid_amount AS outstanding
      FROM rcm.claims c
      JOIN rcm.patients p ON c.patient_id = p.patient_id
      JOIN rcm.providers pr ON c.provider_id = pr.provider_id
      WHERE 1=1
    `;
    const params = [];
    if (status) { params.push(status); query += ` AND c.claim_status=$${params.length}`; }
    if (payer)  { params.push(payer);  query += ` AND c.payer_name=$${params.length}`; }
    query += ' ORDER BY c.service_date DESC LIMIT 100';
    const r = await pool.query(query, params);
    res.json({ success: true, count: r.rows.length, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── DAY 5 ENDPOINTS ──────────────────────────────────────────────

app.get('/api/rcm/providers', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        pr.provider_id,
        pr.provider_name,
        pr.specialty,
        pr.department,
        COUNT(c.claim_id) AS total_claims,
        SUM(c.billed_amount) AS total_billed,
        SUM(c.paid_amount) AS total_collected,
        SUM(c.billed_amount - c.paid_amount) AS total_outstanding,
        ROUND(SUM(c.paid_amount)/NULLIF(SUM(c.billed_amount),0)*100,2) AS collection_rate,
        COUNT(c.claim_id) FILTER (WHERE c.claim_status='denied') AS denied_claims,
        ROUND(COUNT(c.claim_id) FILTER (WHERE c.claim_status='denied')::NUMERIC/NULLIF(COUNT(c.claim_id),0)*100,2) AS denial_rate,
        ROUND(COUNT(c.claim_id) FILTER (WHERE c.claim_status='paid')::NUMERIC/NULLIF(COUNT(c.claim_id),0)*100,2) AS first_pass_rate,
        COUNT(c.claim_id) FILTER (WHERE c.claim_status='pending') AS pending_claims
      FROM rcm.providers pr
      LEFT JOIN rcm.claims c ON pr.provider_id = c.provider_id
      GROUP BY pr.provider_id, pr.provider_name, pr.specialty, pr.department
      ORDER BY total_billed DESC
    `);
    res.json({ success: true, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rcm/payers', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        payer_name,
        COUNT(*) AS total_claims,
        SUM(billed_amount) AS total_billed,
        SUM(paid_amount) AS total_collected,
        SUM(billed_amount - paid_amount) AS total_outstanding,
        ROUND(SUM(paid_amount)/NULLIF(SUM(billed_amount),0)*100,2) AS collection_rate,
        COUNT(*) FILTER (WHERE claim_status='denied') AS denied_claims,
        ROUND(COUNT(*) FILTER (WHERE claim_status='denied')::NUMERIC/NULLIF(COUNT(*),0)*100,2) AS denial_rate,
        ROUND(AVG(paid_amount - billed_amount),2) AS avg_adjustment,
        ROUND(AVG(CASE WHEN claim_status='paid' THEN (submission_date - service_date) END),1) AS avg_days_to_pay
      FROM rcm.claims
      GROUP BY payer_name
      ORDER BY total_billed DESC
    `);
    res.json({ success: true, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rcm/cpt-denials', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        c.cpt_code,
        COUNT(*) AS total_claims,
        COUNT(*) FILTER (WHERE c.claim_status='denied') AS denied_count,
        ROUND(COUNT(*) FILTER (WHERE c.claim_status='denied')::NUMERIC/NULLIF(COUNT(*),0)*100,2) AS denial_rate,
        SUM(c.billed_amount) FILTER (WHERE c.claim_status='denied') AS denied_amount,
        pr.specialty
      FROM rcm.claims c
      JOIN rcm.providers pr ON c.provider_id = pr.provider_id
      WHERE c.cpt_code IS NOT NULL
      GROUP BY c.cpt_code, pr.specialty
      HAVING COUNT(*) FILTER (WHERE c.claim_status='denied') > 0
      ORDER BY denied_count DESC
      LIMIT 10
    `);
    res.json({ success: true, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rcm/provider-payer', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        pr.provider_name,
        c.payer_name,
        COUNT(*) AS claim_count,
        SUM(c.billed_amount) AS billed,
        SUM(c.paid_amount) AS collected,
        ROUND(SUM(c.paid_amount)/NULLIF(SUM(c.billed_amount),0)*100,2) AS collection_rate
      FROM rcm.claims c
      JOIN rcm.providers pr ON c.provider_id = pr.provider_id
      GROUP BY pr.provider_name, c.payer_name
      ORDER BY pr.provider_name, billed DESC
    `);
    res.json({ success: true, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

const PORT = process.env.PORT || 3004;
app.listen(PORT, () => {
  console.log(`RCM API running on port ${PORT}`);
});
