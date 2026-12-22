// ============================================================
//  Webhook بله — تابع Serverless ورسل (Vercel Function)
//  آدرس وبهوک بعد از استقرار: https://<پروژه>.vercel.app/api/webhook
//  اگر BALE_WEBHOOK_SECRET تنظیم شده باشد: /api/webhook?secret=<مقدار>
// ============================================================

const { loadConfig } = require("../src/config");
const { handleUpdate } = require("../src/handler");

module.exports = async (req, res) => {
  // بررسی سلامت (مرورگر/GET)
  if (req.method === "GET") {
    return res.status(200).send("🤖 ربات هوش مصنوعی Free_AIBot (بله) — وبهوک فعال است.");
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

  // متغیرهای الزامی تنظیم نشده؟ (خطای راه‌اندازی را گزارش بده)
  if (cfg.MISSING_ENV && cfg.MISSING_ENV.length) {
    console.error("[webhook] متغیرهای محیطی تنظیم نشده:", cfg.MISSING_ENV.join(", "));
    return res.status(500).json({ ok: false, error: "Missing env vars: " + cfg.MISSING_ENV.join(", ") });
  }

  // پردازش آپدیت و پاسخ سریع 200 به بله
  try {
    await handleUpdate(req.body || {}, cfg);
  } catch (e) {
    console.error("[webhook] خطای هندلر:", e);
  }
  return res.status(200).json({ ok: true });
};
