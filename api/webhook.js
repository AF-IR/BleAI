// ============================================================
//  Webhook بله — تابع Serverless ورسل (Vercel Function)
//  آدرس وبهوک: https://ble-ai.vercel.app/api/webhook
//  ✅ خودترمیم: در هر درخواست (حداکثر هر ۱۰ دقیقه) وبهوک بله بررسی
//  و در صورت نیاز خودکار روی همین آدرس تنظیم می‌شود.
//  🛡️ ضد کرش: GET همیشه ۲۰۰؛ POST همیشه ۲۰۰ (صف آپدیت قفل نشود).
// ============================================================

function safeRequire(path) {
  try { return { mod: require(path), err: null }; }
  catch (e) { console.error("[webhook] require failed:", path, e && e.message); return { mod: null, err: e }; }
}

function safeConfig() {
  const { mod } = safeRequire("../src/config");
  if (mod && typeof mod.loadConfig === "function") {
    try {
      const cfg = mod.loadConfig();
      // پاکسازی فاصله/خط جدید احتمالی انتهای مقادیر (کپی‌پیست از فایل env)
      if (typeof cfg.BALE_BOT_TOKEN === "string") cfg.BALE_BOT_TOKEN = cfg.BALE_BOT_TOKEN.trim();
      if (typeof cfg.GAS_WEBAPP_URL === "string") cfg.GAS_WEBAPP_URL = cfg.GAS_WEBAPP_URL.trim();
      if (typeof cfg.GAS_DB_TOKEN === "string") cfg.GAS_DB_TOKEN = cfg.GAS_DB_TOKEN.trim();
      // باز محاسبه وضعیت ناقص بعد از پاکسازی
      const missing = [];
      if (!cfg.BALE_BOT_TOKEN) missing.push("BALE_BOT_TOKEN");
      if (!cfg.GAS_WEBAPP_URL || !cfg.GAS_DB_TOKEN) missing.push("GAS_WEBAPP_URL / GAS_DB_TOKEN");
      if (!cfg.ZAI_API_KEYS || !cfg.ZAI_API_KEYS.length) missing.push("ZAI_API_KEYS");
      cfg.MISSING_ENV = missing;
      return cfg;
    } catch (e) { console.error("[webhook] loadConfig error:", e && e.message); }
  }
  return { MISSING_ENV: ["BALE_BOT_TOKEN"], BALE_BOT_TOKEN: "", ADMIN_CHAT_ID: "" };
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

// ترمیم خودکار وبهوک — بدون بلاک کردن پاسخ (حداکثر هر ۱۰ دقیقه یک‌بار)
function trySelfHeal(cfg, req) {
  try {
    const { mod: selfheal } = safeRequire("../src/selfheal");
    if (!selfheal) return;
    const host = (req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || process.env.VERCEL_PROJECT_PRODUCTION_URL || "";
    // اجرا در پس‌زمینه؛ خطا فقط لاگ
    selfheal.ensureWebhook(cfg, String(host)).catch(e => console.error("[webhook] selfheal:", e && e.message));
  } catch (e) { console.error("[webhook] selfheal load:", e && e.message); }
}

module.exports = async (req, res) => {
  // ---------- GET: وضعیت (همیشه ۲۰۰) ----------
  if (req.method === "GET") {
    try {
      const cfg = safeConfig();
      trySelfHeal(cfg, req);
      const missing = cfg.MISSING_ENV || [];
      const { mod: store } = safeRequire("../src/store");
      const memMode = store && typeof store.isMemoryMode === "function" ? store.isMemoryMode(cfg) : true;
      let text = "🤖 ربات هوش مصنوعی Free_AIBot (بله) — وبهوک فعال است.";
      if (missing.length) text += "\n⚠️ وضعیت: ناقص — تنظیم نشده: " + missing.join(", ");
      else text += "\n✅ وضعیت: کامل — توکن ربات، کلیدها و دیتابیس تنظیم شده‌اند.";
      text += "\n🗄 دیتابیس: " + (memMode ? "حافظه‌ای موقت (GAS تنظیم نشده)" : "اتصال Google Sheets (GAS)");
      text += "\n🔗 وبهوک: بررسی/تنظیم خودکار روی همین آدرس فعال است.";
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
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

  const { mod: store } = safeRequire("../src/store");
  const memMode = store && typeof store.isMemoryMode === "function" ? store.isMemoryMode(cfg) : true;

  if (cfg.MISSING_ENV && cfg.MISSING_ENV.length) {
    console.error("[webhook] متغیرهای محیطی تنظیم نشده:", cfg.MISSING_ENV.join(", "));
    if (!bootReported && cfg.BALE_BOT_TOKEN && cfg.ADMIN_CHAT_ID) {
      bootReported = true;
      try {
        const { mod: bale } = safeRequire("../src/bale");
        if (bale) await bale.sendMessage(cfg, cfg.ADMIN_CHAT_ID, envReportText(cfg, memMode));
      } catch { /* noop */ }
    }
  }

  try {
    const { mod: handler, err } = safeRequire("../src/handler");
    if (handler && typeof handler.handleUpdate === "function") {
      await handler.handleUpdate(cfg, req.body || {});
    } else {
      console.error("[webhook] handler در دسترس نیست:", err && err.message);
    }
  } catch (e) {
    console.error("[webhook] خطای پردازش آپدیت:", e && (e.stack || e.message));
  }
  return res.status(200).json({ ok: true });
};
