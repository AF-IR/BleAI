// ============================================================
//  Webhook بله — تابع Serverless ورسل (Vercel Function)
//  آدرس وبهوک بعد از استقرار: https://ble-ai.vercel.app/api/webhook
//  اگر BALE_WEBHOOK_SECRET تنظیم شده باشد: /api/webhook?secret=<مقدار>
//
//  🛡️ ضد کرش: این تابع «هرگز» به‌خاطر متغیرهای ناقص ۴۰۴/۵۰۰ نمی‌دهد.
//  - GET همیشه ۲۰۰ (صفحه وضعیت) — حتی بدون هیچ متغیر محیطی
//  - آپدیت بله (POST) همیشه با ۲۰۰ تأیید می‌شود تا صف آپدیت قفل نشود
//  - ماژول‌ها به‌صورت lazy داخل try لود می‌شوند: خطای یک ماژول کل تابع را نمی‌خواباند
// ============================================================

// بارگذاری تنبل و امن ماژول‌ها (اگر فایلی مشکل داشته باشد، تابع باز هم پاسخ می‌دهد)
function safeRequire(path) {
  try { return { mod: require(path), err: null }; }
  catch (e) { console.error("[webhook] require failed:", path, e && e.message); return { mod: null, err: e }; }
}

function safeConfig() {
  const { mod } = safeRequire("../src/config");
  if (mod && typeof mod.loadConfig === "function") {
    try { return mod.loadConfig(); } catch (e) { console.error("[webhook] loadConfig error:", e && e.message); }
  }
  // دیفالت امن: بدون هیچ متغیری هم شیء معتبر برمی‌گردد
  return { MISSING_ENV: ["BALE_BOT_TOKEN"], BALE_BOT_TOKEN: "", ADMIN_CHAT_ID: "" };
}

// گزارش وضعیت متغیرها به‌صورت متن خوانا (مقادیر هرگز فاش نمی‌شوند)
function envReportText(cfg, memoryMode) {
  const lines = ["⚠️ *راه‌اندازی ناقص — گزارش متغیرها:*"];
  const miss = cfg.MISSING_ENV || [];
  if (miss.length) lines.push(`❌ تنظیم نشده: ${miss.join("، ")}`);
  else lines.push("✅ همه متغیرهای الزامی تنظیم شده‌اند.");
  if (memoryMode) {
    lines.push("⚠️ دیتابیس واقعی تنظیم نشده — حالت حافظه‌ای موقت فعال است (داده‌ها بعد از استقرار مجدد پاک می‌شوند).");
  }
  lines.push("💡 راهنما: README.md — بخش متغیرهای محیطی.");
  return lines.join("\n");
}

// گزارش یک‌باره به مدیر در هر کانتینر (جلوگیری از اسپم)
let bootReported = false;

module.exports = async (req, res) => {
  // ---------- بررسی سلامت (مرورگر/GET) — همیشه ۲۰۰، بدون نیاز به متغیر ----------
  if (req.method === "GET") {
    try {
      const cfg = safeConfig();
      const missing = cfg.MISSING_ENV || [];
      const { mod: store } = safeRequire("../src/store");
      const memMode = store && typeof store.isMemoryMode === "function" ? store.isMemoryMode(cfg) : true;
      let text = "🤖 ربات هوش مصنوعی Free_AIBot (بله) — وبهوک فعال است.";
      if (missing.length) text += "\n⚠️ وضعیت: ناقص — تنظیم نشده: " + missing.join(", ");
      else text += "\n✅ وضعیت: کامل";
      text += "\n🗄 دیتابیس: " + (memMode ? "حافظه‌ای موقت (GAS تنظیم نشده)" : "اتصال GAS");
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

  // 🛡️ متغیرها ناقص؟ ربات باز هم ران می‌شود:
  //  - بدون BALE_BOT_TOKEN فقط لاگ (فرستادن پیام ممکن نیست)
  //  - بدون ZAI_API_KEYS موتور پیام «تنظیم نشده» می‌دهد (بدون کرش)
  //  - بدون GAS دیتابیس حافظه‌ای جایگزین می‌شود
  if (cfg.MISSING_ENV && cfg.MISSING_ENV.length) {
    console.error("[webhook] متغیرهای محیطی تنظیم نشده:", cfg.MISSING_ENV.join(", "));
    if (!bootReported && cfg.BALE_BOT_TOKEN && cfg.ADMIN_CHAT_ID) {
      bootReported = true; // فقط یک پیام در طول عمر این نمونه لامبدا
      try {
        const { mod: bale } = safeRequire("../src/bale");
        if (bale) await bale.sendMessage(cfg, cfg.ADMIN_CHAT_ID, envReportText(cfg, memMode));
      } catch { /* پیام نشد؟ بی‌خیال */ }
    }
  }

  // پردازش آپدیت — حتی با پیکربندی ناقص همیشه ۲۰۰ برمی‌گردانیم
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
  // همیشه ۲۰۰ — بله نباید آپدیت را دوباره صف کند
  return res.status(200).json({ ok: true });
};
