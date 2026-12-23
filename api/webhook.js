// ============================================================
//  Webhook بله — تابع Serverless ورسل (Vercel Function)
//  آدرس وبهوک: https://ble-ai.vercel.app/api/webhook
//  ✅ خودترمیم: وبهوک بله خودکار بررسی/تنظیم می‌شود (هر ۱۰ دقیقه)
//  🛡️ ضد کرش: GET همیشه ۲۰۰؛ POST همیشه ۲۰۰ (صف آپدیت قفل نشود)
//  ⚠️ مهم: requireها «استاتیک» هستند تا باندلر ورسل فایل‌های src را
//  داخل لامبدا کپی کند (require پویا = Cannot find module در اجرا)
//  ⚠️ امضای هندلر: handleUpdate(update, cfg) — آپدیت اول، تنظیمات دوم
// ============================================================

const { loadConfig } = require("../src/config");
const { handleUpdate } = require("../src/handler");
const bale = require("../src/bale");
const store = require("../src/store");
const selfheal = require("../src/selfheal");

function safeConfig() {
  try {
    return loadConfig(); // خودش مقادیر را trim می‌کند
  } catch (e) {
    console.error("[webhook] loadConfig error:", e && e.message);
    return { MISSING_ENV: ["CONFIG_ERROR: " + e.message], BALE_BOT_TOKEN: "", ADMIN_CHAT_ID: "", MODELS: [], PLANS: {} };
  }
}

function envReportText(cfg, memoryMode) {
  const lines = ["⚠️ *راه‌اندازی ناقص — گزارش متغیرها:*"];
  const miss = cfg.MISSING_ENV || [];
  if (miss.length) lines.push(`❌ تنظیم نشده: ${miss.join("، ")}`);
  else lines.push("✅ همه متغیرهای الزامی تنظیم شده‌اند.");
  if (memoryMode) lines.push("⚠️ دیتابیس واقعی تنظیم نشده — حالت حافظه‌ای موقت فعال است.");
  lines.push("💡 راهنما: README.md — بخش متغیرهای محیطی.");
  return lines.join("\n");
}

let bootReported = false;

function trySelfHeal(cfg, req) {
  try {
    const host = (req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || process.env.VERCEL_PROJECT_PRODUCTION_URL || "";
    selfheal.ensureWebhook(cfg, String(host)).catch(e => console.error("[webhook] selfheal:", e && e.message));
  } catch (e) { console.error("[webhook] selfheal:", e && e.message); }
}

module.exports = async (req, res) => {
  // ---------- GET: وضعیت (همیشه ۲۰۰) ----------
  if (req.method === "GET") {
    const cfg = safeConfig();

    // عیب‌یابی: ?debug=<رمز پنل> — فقط نام/طول متغیرها (بدون مقدار)
    if (req.query && req.query.debug) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      const secret = (process.env.ADMIN_PANEL_SECRET || "").trim();
      if (!secret || req.query.debug !== secret) return res.status(403).json({ ok: false, error: "debug key اشتباه" });
      const keys = ["BALE_BOT_TOKEN", "GAS_WEBAPP_URL", "GAS_DB_TOKEN", "ZAI_API_KEYS", "ADMIN_CHAT_ID", "BALE_WEBHOOK_SECRET"];
      const report = {};
      for (const k of keys) {
        const v = process.env[k];
        report[k] = v === undefined ? "UNDEFINED" : { len: String(v).length };
      }
      return res.status(200).json({ ok: true, configSource: "static-require", missing: cfg.MISSING_ENV, node: process.version, deploymentId: process.env.VERCEL_DEPLOYMENT_ID, report });
    }

    try {
      trySelfHeal(cfg, req);
      const missing = cfg.MISSING_ENV || [];
      const memMode = store.isMemoryMode(cfg);
      let text = "🤖 ربات هوش مصنوعی Free_AIBot (بله) — وبهوک فعال است.";
      if (missing.length) text += "\n⚠️ وضعیت: ناقص — " + missing.join(", ");
      else text += "\n✅ وضعیت: کامل — توکن ربات، کلیدها و دیتابیس تنظیم شده‌اند.";
      text += "\n🗄 دیتابیس: " + (memMode ? "حافظه‌ای موقت (GAS تنظیم نشده)" : "اتصال Google Sheets (GAS)");
      text += "\n🔗 وبهوک: بررسی/تنظیم خودکار روی همین آدرس فعال است.";
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).send(text);
    } catch (e) {
      console.error("[webhook] GET health error:", e && e.message);
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.status(200).send("🤖 Free_AIBot webhook is alive.");
    }
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  }

  const cfg = safeConfig();
  trySelfHeal(cfg, req);

  // امنیت: سکرت اختیاری وبهوک
  if (cfg.WEBHOOK_SECRET) {
    const provided = (req.query && req.query.secret) || "";
    if (provided !== cfg.WEBHOOK_SECRET) {
      console.error("[webhook] درخواست بدون سکرت معتبر — رد شد.");
      return res.status(403).json({ ok: false, error: "Forbidden" });
    }
  }

  const memMode = store.isMemoryMode(cfg);

  if (cfg.MISSING_ENV && cfg.MISSING_ENV.length) {
    console.error("[webhook] متغیرهای محیطی تنظیم نشده:", cfg.MISSING_ENV.join(", "));
    if (!bootReported && cfg.BALE_BOT_TOKEN && cfg.ADMIN_CHAT_ID) {
      bootReported = true;
      try { await bale.sendMessage(cfg, cfg.ADMIN_CHAT_ID, envReportText(cfg, memMode)); } catch { /* noop */ }
    }
  }

  try {
    // ✅ ترتیب صحیح: آپدیت اول، تنظیمات دوم
    await handleUpdate(req.body || {}, cfg);
  } catch (e) {
    console.error("[webhook] خطای پردازش آپدیت:", e && (e.stack || e.message));
  }
  return res.status(200).json({ ok: true });
};
