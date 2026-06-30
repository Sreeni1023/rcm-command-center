const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const axios = require('axios');
require('dotenv').config();

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

async function getKPI() {
  const r = await pool.query(`
    SELECT
      COUNT(*) AS total_claims,
      ROUND(COUNT(*) FILTER (WHERE claim_status='denied')::NUMERIC/NULLIF(COUNT(*),0)*100,2) AS denial_rate,
      ROUND(SUM(paid_amount)/NULLIF(SUM(billed_amount),0)*100,2) AS collection_rate,
      SUM(billed_amount - paid_amount) AS outstanding_ar,
      COUNT(*) FILTER (WHERE claim_status='denied') AS total_denials,
      COUNT(*) FILTER (WHERE claim_status='pending') AS pending_claims
    FROM rcm.claims
  `);
  return r.rows[0];
}

async function getDenialBreakdown() {
  const r = await pool.query(`
    SELECT denial_category, COUNT(*) AS count, SUM(c.billed_amount) AS amount
    FROM rcm.denials d
    JOIN rcm.claims c ON d.claim_id = c.claim_id
    GROUP BY denial_category
    ORDER BY count DESC
  `);
  return r.rows;
}

async function getGroqAnalysis(kpi, denials) {
  const prompt = `You are a healthcare RCM analyst. Analyze this data and give a 3-sentence insight with action items:
  
KPI Summary:
- Total Claims: ${kpi.total_claims}
- Denial Rate: ${kpi.denial_rate}% (ALERT threshold: 20%)
- Collection Rate: ${kpi.collection_rate}%
- Outstanding AR: $${parseFloat(kpi.outstanding_ar).toLocaleString()}
- Pending Claims: ${kpi.pending_claims}

Top Denial Categories:
${denials.map(d => `- ${d.denial_category}: ${d.count} claims ($${parseFloat(d.amount).toLocaleString()})`).join('\n')}

Provide: 1) What's the biggest risk, 2) Root cause, 3) Recommended action. Be concise and specific.`;

  const response = await axios.post(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      model: 'llama-3.1-8b-instant',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 300,
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        'Content-Type': 'application/json',
      },
    }
  );
  return response.data.choices[0].message.content;
}

async function sendAlert(kpi, denials, aiInsight) {
  const denialRate = parseFloat(kpi.denial_rate);
  const isAlert = denialRate > 20;

  const subject = isAlert
    ? `🚨 ALERT: RCM Denial Rate ${kpi.denial_rate}% — Action Required`
    : `✅ RCM Daily Report — ${new Date().toLocaleDateString('en-IN')}`;

  const html = `
<!DOCTYPE html>
<html>
<head><style>
  body{font-family:Arial,sans-serif;background:#f4f4f4;margin:0;padding:20px;}
  .container{max-width:600px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);}
  .header{background:${isAlert ? '#c53030' : '#1a365d'};color:white;padding:24px 32px;}
  .header h1{margin:0;font-size:1.3rem;}
  .header p{margin:4px 0 0;opacity:0.85;font-size:0.85rem;}
  .body{padding:24px 32px;}
  .kpi-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin:16px 0;}
  .kpi{background:#f7fafc;border-radius:8px;padding:14px;text-align:center;}
  .kpi label{display:block;font-size:0.7rem;color:#718096;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;}
  .kpi value{display:block;font-size:1.4rem;font-weight:700;color:#2d3748;}
  .kpi value.red{color:#c53030;}
  .kpi value.green{color:#276749;}
  .alert-box{background:${isAlert ? '#fff5f5' : '#f0fff4'};border-left:4px solid ${isAlert ? '#c53030' : '#276749'};padding:16px;border-radius:4px;margin:16px 0;}
  .alert-box h3{margin:0 0 8px;color:${isAlert ? '#c53030' : '#276749'};font-size:0.9rem;}
  .alert-box p{margin:0;color:#4a5568;font-size:0.85rem;line-height:1.6;}
  .denial-table{width:100%;border-collapse:collapse;margin:16px 0;font-size:0.82rem;}
  .denial-table th{background:#edf2f7;padding:8px 12px;text-align:left;color:#4a5568;}
  .denial-table td{padding:8px 12px;border-bottom:1px solid #edf2f7;color:#2d3748;}
  .footer{background:#f7fafc;padding:16px 32px;font-size:0.75rem;color:#718096;text-align:center;}
</style></head>
<body>
<div class="container">
  <div class="header">
    <h1>${isAlert ? '🚨 DENIAL RATE ALERT' : '📊 RCM Daily Report'}</h1>
    <p>Generated: ${new Date().toLocaleString('en-IN')} | RCM Command Center — sreeniverse.com</p>
  </div>
  <div class="body">
    <div class="kpi-grid">
      <div class="kpi"><label>Denial Rate</label><value class="${parseFloat(kpi.denial_rate) > 20 ? 'red' : 'green'}">${kpi.denial_rate}%</value></div>
      <div class="kpi"><label>Collection Rate</label><value class="green">${kpi.collection_rate}%</value></div>
      <div class="kpi"><label>Total Claims</label><value>${kpi.total_claims}</value></div>
      <div class="kpi"><label>Outstanding AR</label><value class="red">$${parseFloat(kpi.outstanding_ar).toLocaleString('en-US', {maximumFractionDigits:0})}</value></div>
      <div class="kpi"><label>Denials</label><value class="red">${kpi.total_denials}</value></div>
      <div class="kpi"><label>Pending</label><value>${kpi.pending_claims}</value></div>
    </div>

    <div class="alert-box">
      <h3>🤖 AI Analysis (Groq)</h3>
      <p>${aiInsight.replace(/\n/g, '<br>')}</p>
    </div>

    <h3 style="color:#2d3748;font-size:0.9rem;margin:16px 0 8px;">Denial Breakdown</h3>
    <table class="denial-table">
      <thead><tr><th>Category</th><th>Claims</th><th>Amount</th></tr></thead>
      <tbody>
        ${denials.map(d => `<tr><td>${d.denial_category}</td><td>${d.count}</td><td>$${parseFloat(d.amount).toLocaleString('en-US',{maximumFractionDigits:0})}</td></tr>`).join('')}
      </tbody>
    </table>

    <p style="font-size:0.8rem;color:#718096;margin-top:16px;">
      View live dashboard: <a href="https://dashboard.sreeniverse.com/dashboard">dashboard.sreeniverse.com</a>
    </p>
  </div>
  <div class="footer">RCM Command Center — Project #3 | Sreeniverse © 2026 | Auto-generated alert</div>
</div>
</body>
</html>`;

  await transporter.sendMail({
    from: `"RCM Command Center" <${process.env.GMAIL_USER}>`,
    to: process.env.GMAIL_USER,
    subject,
    html,
  });

  console.log(`✅ Email sent: ${subject}`);
}

async function main() {
  try {
    console.log('🔍 Checking RCM KPIs...');
    const kpi = await getKPI();
    const denials = await getDenialBreakdown();
    console.log(`📊 Denial Rate: ${kpi.denial_rate}%`);

    console.log('🤖 Getting Groq AI analysis...');
    const aiInsight = await getGroqAnalysis(kpi, denials);
    console.log('AI Insight:', aiInsight);

    console.log('📧 Sending email alert...');
    await sendAlert(kpi, denials, aiInsight);

    console.log('✅ Day 7 complete!');
    process.exit(0);
  } catch (err) {
    console.error('❌ Error:', err.message);
    process.exit(1);
  }
}

main();
