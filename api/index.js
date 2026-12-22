// ============================================================
//  صفحه خانگی ساده — تست سلامت استقرار
//  بعد از Deploy این آدرس باید بنویس: 🤖 ربات فعال است
//  https://<پروژه>.vercel.app/
//  وبهوک اصلی: /api/webhook
// ============================================================

module.exports = (req, res) => {
  res.status(200).send(
    "<!DOCTYPE html><html lang='fa' dir='rtl'><head><meta charset='utf-8'>" +
    "<meta name='viewport' content='width=device-width, initial-scale=1'>" +
    "<title>Free_AIBot — بله</title>" +
    "<style>body{font-family:Tahoma,Arial,sans-serif;background:#0d1117;color:#e6edf3;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}" +
    ".card{max-width:520px;margin:20px;padding:28px;background:#161b22;border:1px solid #30363d;border-radius:14px}" +
    "h1{font-size:22px;margin:0 0 12px}p{line-height:1.9;margin:8px 0}code{background:#30363d;padding:2px 8px;border-radius:6px;direction:ltr;display:inline-block}" +
    ".ok{color:#3fb950;font-weight:bold}.muted{color:#8b949e;font-size:13px}</style></head><body><div class='card'>" +
    "<h1>🤖 ربات هوش مصنوعی Free_AIBot</h1>" +
    "<p><span class='ok'>✅ استقرار موفق — این سرور فعال است.</span></p>" +
    "<p>آدرس وبهوک بله: <code>/api/webhook</code></p>" +
    "<p class='muted'>این صفحه فقط برای تست سلامت است. ربات در پیام‌رسان بله در دسترس است: @Free_AIBot</p>" +
    "</div></body></html>"
  );
};
