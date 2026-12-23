// ============================================================
//  API پنل مدیریت تحت وب — /api/admin
//  POST { action, params } + هدر x-admin-secret = ADMIN_PANEL_SECRET
//  GET  → وضعیت سرویس (بدون فاش کردن هیچ مقداری)
//  🛡️ ضد کرش + ضد بروت‌فورس: ۵ تلاش ناموفق در ۱۰ دقیقه → قفل موقت
//  ⚠️ requireها استاتیک‌اند تا ورسل فایل‌های src را باندل کند.
// ============================================================

const { loadConfig } = require("../src/config");
const admin = require("../src/admin");

function safeConfig() {
  try { return loadConfig(); }
  catch (e) {
    console.error("[api/admin] config error:", e && e.message);
    return { MISSING_ENV: ["CONFIG_ERROR"], ADMIN_PANEL_SECRET: (process.env.ADMIN_PANEL_SECRET || "").trim() };
  }
}

// محدودساز تلاش ورود (per container)
const attempts = new Map(); // ip -> { fails, lockedUntil }
function rateCheck(ip) {
  const a = attempts.get(ip);
  if (a && a.lockedUntil && Date.now() < a.lockedUntil) {
    return { blocked: true, waitSec: Math.ceil((a.lockedUntil - Date.now()) / 1000) };
  }
  return { blocked: false };
}
function rateFail(ip) {
  const a = attempts.get(ip) || { fails: 0, lockedUntil: 0 };
  a.fails++;
  if (a.fails >= 5) { a.lockedUntil = Date.now() + 10 * 60 * 1000; a.fails = 0; }
  attempts.set(ip, a);
}
function rateOk(ip) { attempts.delete(ip); }

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    const cfg = safeConfig();
    return res.status(200).json({
      ok: true,
      service: "Free_AIBot admin API",
      panel: "/panel",
      secretConfigured: !!cfg.ADMIN_PANEL_SECRET,
      missingEnv: cfg.MISSING_ENV || []
    });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  }

  const ip = String((req.headers && (req.headers["x-forwarded-for"] || "")) || "unknown").split(",")[0].trim();
  const rc = rateCheck(ip);
  if (rc.blocked) {
    return res.status(429).json({ ok: false, error: `تلاش زیاد — ${rc.waitSec} ثانیه صبر کنید` });
  }

  const cfg = safeConfig();
  if (!cfg.ADMIN_PANEL_SECRET) {
    return res.status(200).json({ ok: false, error: "ADMIN_PANEL_SECRET در ورسل تنظیم نشده — پنل غیرفعال است. آن را در Environment Variables پروژه اضافه و Redeploy کنید." });
  }

  const provided = String((req.headers && req.headers["x-admin-secret"]) || (req.body && req.body.secret) || "");
  if (!provided || provided !== cfg.ADMIN_PANEL_SECRET) {
    rateFail(ip);
    return res.status(403).json({ ok: false, error: "رمز پنل اشتباه است" });
  }
  rateOk(ip);

  const body = req.body || {};
  const action = String(body.action || "");
  if (!action) return res.status(400).json({ ok: false, error: "action لازم است" });

  try {
    const out = await admin.handleAction(cfg, action, body.params || {});
    return res.status(200).json(out);
  } catch (e) {
    console.error("[api/admin] action error:", action, e && (e.stack || e.message));
    return res.status(200).json({ ok: false, error: String((e && e.message) || "خطای داخلی") });
  }
};
