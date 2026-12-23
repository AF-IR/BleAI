// ============================================================
//  صفحه وضعیت سرور — /api (و /api/index)
//  🛡️ کاملاً بدون نیاز به متغیر محیطی: حتی اگر هیچ متغیری در ورسل
//  ثبت نشده باشد، این تابع همیشه ۲۰۰ برمی‌گرداند و هرگز کرش نمی‌کند.
//  صفحه اصلی سایت: / (فایل index.html در ریشه ریپو)
//  وبهوک اصلی ربات: /api/webhook
// ============================================================

const HOME_HTML =
  "<!DOCTYPE html><html lang='fa' dir='rtl'><head><meta charset='utf-8'>" +
  "<meta name='viewport' content='width=device-width, initial-scale=1'>" +
  "<title>Free_AIBot — بله</title>" +
  "<style>body{font-family:Tahoma,Arial,sans-serif;background:#0d1117;color:#e6edf3;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}" +
  ".card{max-width:520px;margin:20px;padding:28px;background:#161b22;border:1px solid #30363d;border-radius:14px}" +
  "h1{font-size:22px;margin:0 0 12px}p{line-height:1.9;margin:8px 0}code{background:#30363d;padding:2px 8px;border-radius:6px;direction:ltr;display:inline-block}" +
  "a{color:#58a6ff;text-decoration:none}.ok{color:#3fb950;font-weight:bold}.warn{color:#d29922}.muted{color:#8b949e;font-size:13px}</style></head><body><div class='card'>" +
  "<h1>🤖 ربات هوش مصنوعی Free_AIBot</h1>" +
  "<p><span class='ok'>✅ استقرار موفق — این سرور فعال است.</span></p>" +
  "<p>آدرس وبهوک بله: <code>/api/webhook</code></p>" +
  "<p><a href='/'>🏠 صفحه اصلی</a> · <a href='/api/webhook'>📡 وضعیت وبهوک</a> · <a href='https://ble.ir/Free_AIBot'>🚀 ربات در بله</a></p>" +
  "<p class='muted'>ربات در پیام‌رسان بله در دسترس است: @Free_AIBot</p>" +
  "</div></body></html>";

module.exports = (req, res) => {
  try {
    // گزارش وضعیت متغیرها — فقط «نام» متغیرهای تنظیم‌نشده، بدون هیچ مقداری
    let missing = [];
    try {
      const { loadConfig } = require("../src/config");
      const cfg = loadConfig();
      missing = (cfg && cfg.MISSING_ENV) || [];
    } catch (e) {
      // حتی اگر config خطا بدهد، صفحه وضعیت باز هم نمایش داده می‌شود
      console.error("[api/index] config error:", e && e.message);
    }

    const wantsJson =
      (req.query && (req.query.format === "json" || req.query.json !== undefined)) ||
      String((req.headers && req.headers.accept) || "").includes("application/json");

    if (wantsJson) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.status(200).send(JSON.stringify({
        ok: true,
        bot: "Free_AIBot",
        platform: "bale",
        webhook: "/api/webhook",
        configured: missing.length === 0,
        missing_env: missing
      }));
    }

    let html = HOME_HTML;
    if (missing.length) {
      html = html.replace(
        "<p class='muted'>",
        "<p class='warn'>⚠️ متغیرهای تنظیم‌نشده: <code>" + missing.join(", ") + "</code></p><p class='muted'>"
      );
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(html);
  } catch (e) {
    // آخرین خط دفاع: تحت هیچ شرایطی ۵۰۰ نده
    console.error("[api/index] unexpected:", e && e.message);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(HOME_HTML);
  }
};
