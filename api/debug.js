// ============================================================
//  تشخیص محیط اجرا — /api/debug?key=ADMIN_PANEL_SECRET
//  فقط «نام» متغیرها و طول مقدارشان را نشان می‌دهد (بدون افشای مقدار)
//  برای عیب‌یابی مشکل «متغیر هست ولی فانکشن نمی‌بیند»
// ============================================================

module.exports = (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  let secret = "";
  try { secret = (process.env.ADMIN_PANEL_SECRET || "").trim(); } catch {}
  const key = (req.query && req.query.key) || "";
  if (!secret || key !== secret) {
    return res.status(403).json({ ok: false, error: "key لازم است (رمز پنل)" });
  }
  const interesting = [
    "BALE_BOT_TOKEN", "ADMIN_CHAT_ID", "ADMIN_PANEL_SECRET", "ZAI_API_KEYS",
    "GAS_WEBAPP_URL", "GAS_DB_TOKEN", "OPENROUTER_API_KEYS", "BALE_WEBHOOK_SECRET",
    "BOT_USERNAME", "FREE_DAILY_LIMIT", "USE_TEST_PAYMENT"
  ];
  const report = {};
  for (const k of interesting) {
    const v = process.env[k];
    report[k] = v === undefined ? "UNDEFINED" : { len: String(v).length, trimmedLen: String(v).trim().length };
  }
  let cfgInfo = null;
  try {
    const { loadConfig } = require("../src/config");
    const cfg = loadConfig();
    cfgInfo = { missing: cfg.MISSING_ENV, tokenSet: !!cfg.BALE_BOT_TOKEN, gasSet: !!(cfg.GAS_WEBAPP_URL && cfg.GAS_DB_TOKEN) };
  } catch (e) { cfgInfo = { error: e.message }; }
  return res.status(200).json({
    ok: true,
    runtime: { node: process.version, region: process.env.VERCEL_REGION, env: process.env.VERCEL_ENV, deploymentId: process.env.VERCEL_DEPLOYMENT_ID },
    envTotalKeys: Object.keys(process.env).length,
    report, cfgInfo
  });
};
