// ============================================================
//  ترمیم خودکار وبهوک (Self-Heal)
//  در اولین درخواست هر کانتینر، وبهوک بله بررسی می‌شود؛ اگر ست
//  نشده یا به آدرس دیگری اشاره کند، خودکار روی وبهوک همین سایت
//  تنظیم می‌شود (با سکرت اگر BALE_WEBHOOK_SECRET موجود باشد).
//  حداکثر هر ۱۰ دقیقه یک بررسی — بدون اسپم به API بله.
// ============================================================

const CHECK_INTERVAL_MS = 10 * 60 * 1000;
let lastCheckAt = 0;
let lastResult = null;

async function baleRaw(token, method, payload) {
  const r = await fetch("https://tapi.bale.ai/bot" + token + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {})
  });
  return r.json();
}

// آدرس وبهوک مطلوب برای این استقرار
function desiredWebhookUrl(cfg, host) {
  if (!host) return "";
  let url = "https://" + host + "/api/webhook";
  if (cfg.WEBHOOK_SECRET) url += "?secret=" + encodeURIComponent(cfg.WEBHOOK_SECRET);
  return url;
}

// host: دامنه فعلی (از req.headers.host یا VERCEL_PROJECT_PRODUCTION_URL)
async function ensureWebhook(cfg, host) {
  const now = Date.now();
  if (now - lastCheckAt < CHECK_INTERVAL_MS) return lastResult;
  lastCheckAt = now;

  if (!cfg.BALE_BOT_TOKEN) {
    lastResult = { ok: false, skipped: true, reason: "BALE_BOT_TOKEN تنظیم نشده" };
    return lastResult;
  }
  const desired = desiredWebhookUrl(cfg, host || process.env.VERCEL_PROJECT_PRODUCTION_URL || "");
  if (!desired) {
    lastResult = { ok: false, skipped: true, reason: "دامنه استقرار مشخص نیست" };
    return lastResult;
  }

  try {
    const info = await baleRaw(cfg.BALE_BOT_TOKEN, "getWebhookInfo", {});
    if (!info.ok) {
      lastResult = { ok: false, error: String(info.description || info.error || "getWebhookInfo failed") };
      console.error("[selfheal] getWebhookInfo:", lastResult.error);
      return lastResult;
    }
    const current = (info.result && info.result.url) || "";
    if (current === desired) {
      lastResult = { ok: true, alreadySet: true, url: current };
      return lastResult;
    }
    const set = await baleRaw(cfg.BALE_BOT_TOKEN, "setWebhook", { url: desired });
    if (set.ok) {
      console.log("[selfheal] وبهوک خودکار تنظیم شد:", desired.replace(/secret=[^&]+/, "secret=***"));
      lastResult = { ok: true, fixed: true, url: desired, previous: current };
    } else {
      lastResult = { ok: false, error: String(set.description || set.error || "setWebhook failed") };
      console.error("[selfheal] setWebhook:", lastResult.error);
    }
    return lastResult;
  } catch (e) {
    lastResult = { ok: false, error: e.message };
    console.error("[selfheal] exception:", e.message);
    return lastResult;
  }
}

module.exports = { ensureWebhook, desiredWebhookUrl };
