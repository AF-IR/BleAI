// ============================================================
//  Webhook بله — تابع Serverless ورسل (Vercel Function)
//  آدرس وبهوک بعد از استقرار: https://<پروژه>.vercel.app/api/webhook
//  اگر BALE_WEBHOOK_SECRET تنظیم شده باشد: /api/webhook?secret=<مقدار>
//
//  🛡️ ضد کرش: این تابع «هرگز» به‌خاطر متغیرهای ناقص ۵۰۰ نمی‌دهد.
//  آپدیت بله همیشه با ۲۰۰ تأیید می‌شود تا صف آپدیت قفل نشود؛
//  خطای راه‌اندازی به‌جای پاسخ HTTP به «مدیر ربات» پیام داده می‌شود.
// ============================================================

const { loadConfig } = require("../src/config");
const { handleUpdate } = require("../src/handler");
const { sendMessage } = require("../src/bale");
const store = require("../src/store");

// گزارش وضعیت متغیرها به‌صورت متن خوانا (مقادیر هرگز فاش نمی‌شوند)
function envReportText(cfg) {
  const lines = ["⚠️ *راه‌اندازی ناقص — گزارش متغیرها:*"];
  const miss = cfg.MISSING_ENV || [];
  if (miss.length) lines.push(`❌ تنظیم نشده: ${miss.join("، ")}`);
  else lines.push("✅ همه متغیرهای الزامی تنظیم شده‌اند.");
  if (store.isMemoryMode(cfg)) {
    lines.push("⚠️ دیتابیس واقعی تنظیم نشده — حالت حافظه‌ای موقت فعال است (داده‌ها بعد از استقرار مجدد پاک می‌شوند).");
  }
  lines.push("💡 راهنما: README.md — بخش متغیرهای محیطی.");
  return lines.join("\n");
}

// گزارش یک‌باره به مدیر در هر کانتینر (جلوگیری از اسپم)
let bootReported = false;

module.exports = async (req, res) => {
  // بررسی سلامت (مرورگر/GET)
  if (req.method === "GET") {
    const cfg = loadConfig();
    const missing = cfg.MISSING_ENV || [];
    let text = "🤖 ربات هوش مصنوعی Free_AIBot (بله) — وبهوک فعال است.";
    if (missing.length) text += "\n⚠️ وضعیت: ناقص — تنظیم نشده: " + missing.join(", ");
    else text += "\n✅ وضعیت: کامل";
    text += "\n🗄 دیتابیس: " + (store.isMemoryMode(cfg) ? "حافظه‌ای موقت (GAS تنظیم نشده)" : "اتصال GAS");
    return res.status(200).send(text);
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  }

  const cfg = loadConfig();

  // امنیت: سکرت اختیاری وبهوک
  if (cfg.WEBHOOK_SECRET) {
    const provided = (req.query && req.query.secret) || "";
    if (provided !== cfg.WEBHOOK_SECRET) {
      console.error("[webhook] درخواست بدون سکرت معتبر — رد شد.");
      return res.status(403).json({ ok: false, error: "Forbidden" });
    }
  }

  // 🛡️ متغیرها ناقص؟ ربات باز هم ران می‌شود:
  //  - بدون BALE_BOT_TOKEN فقط لاگ (فرستادن پیام ممکن نیست)
  //  - بدون ZAI_API_KEYS موتور پیام «تنظیم نشده» می‌دهد (بدون کرش)
  //  - بدون GAS دیتابیس حافظه‌ای جایگزین می‌شود
  if (cfg.MISSING_ENV && cfg.MISSING_ENV.length) {
    console.error("[webhook] متغیرهای محیطی تنظیم نشده:", cfg.MISSING_ENV.join(", "));
    if (!bootReported && cfg.BALE_BOT_TOKEN && cfg.ADMIN_CHAT_ID) {
      bootReported = true; // فقط یک پیام در طول عمر این instanceof لامبدا
      try { await sendMessage(cfg, cfg.ADMIN_CHAT_ID, envReportText(cfg)); } catch { /* پیام نشد؟ بی‌خیال */ }
    }
  }

  // پردازش آپدیت — حتی با پیکربندی ناقص؛ خطاها در هندلر هندل می‌شوند
  try {
    await handleUpdate(req.body || {}, cfg);
  } catch (e) {
    console.error("[webhook] خطای هندلر:", e);
  }
  // همیشه ۲۰۰ تا صف آپدیت بله قفل نشود (خطاها در Vercel Logs قابل مشاهده‌اند)
  return res.status(200).json({ ok: true });
};
