// ============================================================
//  منطق پنل مدیریت تحت وب — /panel
//  امنیت: همه اکشن‌ها با ADMIN_PANEL_SECRET (هدر x-admin-secret)
//  قابلیت‌ها: آمار، کاربران (جستجو/جزئیات/ویرایش/اشتراک/ریست)،
//  پیام گروهی متنی و تصویری (لینک مستقیم) با انتخاب تعداد گیرنده،
//  پیام تکی، مدیریت کانال‌های اسپانسر، تنظیم/حذف وبهوک بله
//  🛡️ ضد کرش: بدون متغیرها هم پنل بالا می‌آید و پیام راهنما می‌دهد.
// ============================================================

const policies = require("./policies");
const jalali = require("./jalali");

function deps() {
  const out = {};
  try { out.store = require("./store"); } catch (e) { out.store = null; console.error("[admin] store load:", e.message); }
  try { out.bale = require("./bale"); } catch (e) { out.bale = null; console.error("[admin] bale load:", e.message); }
  return out;
}

// فراخوانی مستقیم API بله (برای متدهایی مثل setWebhook که در bale.js نیستند)
async function baleRaw(cfg, method, payload) {
  if (!cfg.BALE_BOT_TOKEN) return { ok: false, error: "BALE_BOT_TOKEN تنظیم نشده" };
  try {
    const r = await fetch("https://tapi.bale.ai/bot" + cfg.BALE_BOT_TOKEN + "/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {})
    });
    return await r.json();
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- انتخاب گیرندگان پیام گروهی ----------
// audience: all | free | premium | first_n | inactive
// count: سقف تعداد گیرنده (۰ = بدون سقف) | chatIds: فهرست دستی (اختیاری)
async function selectTargets(cfg, store, audience, count, chatIds) {
  let users = [];
  if (Array.isArray(chatIds) && chatIds.length) {
    users = chatIds.map(id => ({ chat_id: String(id) }));
  } else {
    users = await store.getAllUsers(cfg);
    const today = jalali.tehranDateStr(Date.now());
    if (audience === "free") users = users.filter(u => policies.resolveTier(u, today) === "free");
    else if (audience === "premium") users = users.filter(u => policies.resolveTier(u, today) !== "free");
    else if (audience === "inactive") {
      const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      users = users.filter(u => !u.last_message_time || Number(u.last_message_time) < weekAgo);
    }
    // first_n و all: بدون فیلتر
  }
  const n = Number(count) || 0;
  if (n > 0) users = users.slice(0, n);
  return users;
}

// ---------- ارسال گروهی دسته‌ای (ضد کرش، با گزارش) ----------
async function broadcast(cfg, opts) {
  const { store, bale } = deps();
  if (!store || !bale) return { ok: false, error: "ماژول‌های ربات در دسترس نیستند" };
  if (!cfg.BALE_BOT_TOKEN) return { ok: false, error: "BALE_BOT_TOKEN تنظیم نشده — ارسال ممکن نیست" };

  const text = String(opts.text || "").trim();
  const photoUrl = String(opts.photoUrl || "").trim();
  if (!text && !photoUrl) return { ok: false, error: "متن یا لینک تصویر لازم است" };
  if (photoUrl && !/^https?:\/\//i.test(photoUrl)) return { ok: false, error: "لینک تصویر باید با http(s) شروع شود" };

  const targets = await selectTargets(cfg, store, opts.audience || "all", opts.count, opts.chatIds);
  if (!targets.length) return { ok: false, error: "هیچ گیرنده‌ای با این فیلتر پیدا نشد" };

  // سقف امن هر اجرا (محدودیت زمانی سرورلس)
  const MAX_PER_RUN = 200;
  const batch = targets.slice(0, MAX_PER_RUN);
  let sent = 0, failed = 0;
  const errors = [];
  for (const u of batch) {
    try {
      const res = photoUrl
        ? await bale.sendPhoto(cfg, u.chat_id, photoUrl, text || undefined)
        : await bale.sendMessage(cfg, u.chat_id, text);
      if (res && res.ok) sent++;
      else { failed++; if (errors.length < 5) errors.push(String(u.chat_id) + ": " + ((res && res.error) || "نامشخص")); }
    } catch (e) {
      failed++;
      if (errors.length < 5) errors.push(String(u.chat_id) + ": " + e.message);
    }
    await sleep(60); // ملایم با API بله
  }
  return {
    ok: true, sent, failed,
    totalMatched: targets.length,
    processed: batch.length,
    remaining: Math.max(0, targets.length - batch.length),
    errors,
    note: targets.length > MAX_PER_RUN ? "برای بقیه گیرندگان، ارسال را دوباره اجرا کنید" : undefined
  };
}

// ---------- خلاصه کاربر برای نمایش ----------
function userSummary(u) {
  const today = jalali.tehranDateStr(Date.now());
  const tier = policies.resolveTier(u, today);
  return {
    chat_id: String(u.chat_id),
    tier,
    subscription: u.subscription || "free",
    plan_type: u.plan_type || "",
    expiry_date: u.expiry_date ? jalali.formatJalali(u.expiry_date) : "",
    referral_pro_until: u.referral_pro_until ? jalali.formatJalali(String(u.referral_pro_until).slice(0, 10)) : "",
    daily_used: Number(u.daily_used) || 0,
    total_messages: Number(u.total_messages) || 0,
    referral_count: Number(u.referral_count) || 0,
    invite_code: u.invite_code || "",
    last_message_time: Number(u.last_message_time) || 0,
    last_active: u.last_message_time ? jalali.formatJalali(jalali.tehranDateStr(Number(u.last_message_time))) : "—",
    created_at: u.created_at ? String(u.created_at).slice(0, 10) : "",
    selected_model_id: u.selected_model_id || ""
  };
}

// ---------- اکشن اصلی ----------
async function handleAction(cfg, action, p) {
  p = p || {};
  const { store, bale } = deps();
  const needStore = () => { if (!store) throw new Error("ماژول دیتابیس در دسترس نیست"); };

  switch (action) {
    // ----- وضعیت / آمار -----
    case "status": {
      const memory = store ? store.isMemoryMode(cfg) : true;
      return {
        ok: true,
        bot: { username: cfg.BOT_USERNAME, tokenSet: !!cfg.BALE_BOT_TOKEN },
        env: { missing: cfg.MISSING_ENV || [], memoryDb: memory },
        engines: (cfg.MODELS || []).map(m => ({ id: m.id, provider: m.provider, name: m.name })),
        settings: {
          freeDailyLimit: cfg.FREE_DAILY_LIMIT,
          referralProDays: cfg.REFERRAL_PRO_DAYS,
          plans: cfg.PLANS
        }
      };
    }
    case "stats": {
      needStore();
      const s = await store.getStats(cfg);
      const today = jalali.tehranDateStr(Date.now());
      return { ok: true, stats: Object.assign({}, s, { todayJalali: jalali.formatJalali(today) }) };
    }

    // ----- کاربران -----
    case "users": {
      needStore();
      let users = await store.getAllUsers(cfg);
      const q = String(p.q || "").trim();
      if (q) users = users.filter(u => String(u.chat_id).includes(q) || String(u.invite_code || "").includes(q.toUpperCase()));
      if (p.tier && p.tier !== "all") {
        const today = jalali.tehranDateStr(Date.now());
        users = users.filter(u => {
          const t = policies.resolveTier(u, today);
          return p.tier === "free" ? t === "free" : t !== "free";
        });
      }
      users.sort((a, b) => (Number(b.last_message_time) || 0) - (Number(a.last_message_time) || 0));
      const offset = Number(p.offset) || 0, limit = Math.min(Number(p.limit) || 50, 200);
      return { ok: true, total: users.length, users: users.slice(offset, offset + limit).map(userSummary) };
    }
    case "user_get": {
      needStore();
      if (!p.chatId) return { ok: false, error: "chatId لازم است" };
      const u = await store.getUser(cfg, String(p.chatId));
      return { ok: true, user: userSummary(u), raw: u };
    }
    case "user_grant": {
      needStore();
      if (!p.chatId) return { ok: false, error: "chatId لازم است" };
      const days = Number(p.days) || 30;
      const planType = p.planType === "yearly" ? "yearly" : "monthly";
      const u = await store.getUser(cfg, String(p.chatId));
      const { expiryStr, daysLeft } = jalali.computeNewExpiry(u.subscription, u.expiry_date, days, Date.now());
      u.subscription = "premium"; u.plan_type = planType; u.expiry_date = expiryStr;
      await store.saveUser(cfg, u);
      if (bale && cfg.BALE_BOT_TOKEN) {
        try { await bale.sendMessage(cfg, p.chatId, `🎉 اشتراک پرو شما فعال شد!\n📅 اعتبار تا: ${jalali.formatJalali(expiryStr)} (${jalali.toPersianDigits(daysLeft)} روز)`); } catch {}
      }
      return { ok: true, expiry: jalali.formatJalali(expiryStr), daysLeft };
    }
    case "user_revoke": {
      needStore();
      if (!p.chatId) return { ok: false, error: "chatId لازم است" };
      const u = await store.getUser(cfg, String(p.chatId));
      u.subscription = "free"; u.expiry_date = ""; u.plan_type = "";
      await store.saveUser(cfg, u);
      return { ok: true };
    }
    case "user_reset_quota": {
      needStore();
      if (!p.chatId) return { ok: false, error: "chatId لازم است" };
      const u = await store.getUser(cfg, String(p.chatId));
      u.daily_used = 0; u.last_date = null; u.last_message_time = 0;
      await store.saveUser(cfg, u);
      return { ok: true };
    }

    // ----- پیام‌ها -----
    case "send_single": {
      if (!bale) return { ok: false, error: "ماژول بله در دسترس نیست" };
      if (!cfg.BALE_BOT_TOKEN) return { ok: false, error: "BALE_BOT_TOKEN تنظیم نشده" };
      if (!p.chatId || (!p.text && !p.photoUrl)) return { ok: false, error: "chatId و متن یا تصویر لازم است" };
      const res = p.photoUrl
        ? await bale.sendPhoto(cfg, p.chatId, p.photoUrl, p.text || undefined)
        : await bale.sendMessage(cfg, p.chatId, p.text);
      return { ok: !!(res && res.ok), error: res && !res.ok ? String(res.error || res.description || "خطای بله") : undefined };
    }
    case "broadcast_preview": {
      needStore();
      const targets = await selectTargets(cfg, store, p.audience || "all", p.count, p.chatIds);
      return { ok: true, count: targets.length, sample: targets.slice(0, 10).map(u => String(u.chat_id)) };
    }
    case "broadcast": {
      return await broadcast(cfg, p);
    }

    // ----- کانال‌های اسپانسر -----
    case "channels_list": {
      needStore();
      return { ok: true, channels: await store.getChannels(cfg) };
    }
    case "channel_add": {
      needStore();
      if (!p.id || !p.name || !p.link) return { ok: false, error: "id و name و link لازم است" };
      await store.addChannel(cfg, { id: String(p.id), name: String(p.name), link: String(p.link) });
      return { ok: true };
    }
    case "channel_remove": {
      needStore();
      if (!p.id) return { ok: false, error: "id لازم است" };
      await store.removeChannel(cfg, String(p.id));
      return { ok: true };
    }

    // ----- وبهوک -----
    case "webhook_info": {
      const r = await baleRaw(cfg, "getWebhookInfo");
      return { ok: !!(r && r.ok), result: r && r.result, error: r && !r.ok ? String(r.error || r.description || "خطا") : undefined };
    }
    case "webhook_set": {
      let url = String(p.url || "").trim();
      if (!url) {
        // دیفالت: وبهوک همین استقرار
        const host = p.host || "";
        if (!host) return { ok: false, error: "آدرس وبهوک لازم است" };
        url = "https://" + host + "/api/webhook";
      }
      if (!/^https:\/\//i.test(url)) return { ok: false, error: "آدرس وبهوک باید https باشد" };
      if (cfg.WEBHOOK_SECRET && !url.includes("secret=")) {
        url += (url.includes("?") ? "&" : "?") + "secret=" + encodeURIComponent(cfg.WEBHOOK_SECRET);
      }
      const r = await baleRaw(cfg, "setWebhook", { url });
      return { ok: !!(r && r.ok), url, error: r && !r.ok ? String(r.error || r.description || "خطا") : undefined };
    }
    case "webhook_delete": {
      const r = await baleRaw(cfg, "deleteWebhook", {});
      return { ok: !!(r && r.ok), error: r && !r.ok ? String(r.error || r.description || "خطا") : undefined };
    }

    default:
      return { ok: false, error: "اکشن ناشناخته: " + action };
  }
}

module.exports = { handleAction, selectTargets, userSummary };
