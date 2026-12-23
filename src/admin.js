// ============================================================
//  منطق پنل مدیریت تحت وب — /panel
//  امنیت: همه اکشن‌ها با ADMIN_PANEL_SECRET (هدر x-admin-secret)
//  ✅ منطبق با API واقعی src/store.js:
//     allUsers / allUserIds / allPayments / getChannels / setChannels / ping
//  آمار به‌صورت محلی از روی کاربران و پرداخت‌ها محاسبه می‌شود.
//  🛡️ ضد کرش: بدون متغیرها هم پنل بالا می‌آید و پیام راهنما می‌دهد.
// ============================================================

const policies = require("./policies");
const jalali = require("./jalali");

function deps() {
  const out = {};
  try { out.store = require("./store"); } catch (e) { out.store = null; console.error("[admin] store load:", e.message); }
  try { out.bale = require("./bale"); } catch (e) { out.bale = null; console.error("[admin] bale load:", e.message); }
  try { out.selfheal = require("./selfheal"); } catch (e) { out.selfheal = null; }
  return out;
}

// فراخوانی مستقیم API بله (متدهایی مثل setWebhook که در bale.js نیستند)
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

// ---------- آمار (محاسبه محلی — مثل /stats خود ربات) ----------
async function computeStats(cfg, store) {
  const users = await store.allUsers(cfg);
  const todayStr = jalali.tehranDateStr(Date.now());
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let premium = 0, referralPro = 0, free = 0, allMessages = 0, today = 0, activeToday = 0, activeWeek = 0, referrals = 0;
  for (const u of users) {
    allMessages += Number(u.total_messages) || 0;
    referrals += Number(u.referral_count) || 0;
    const tier = policies.resolveTier(u, todayStr);
    if (tier === "premium") premium++;
    else if (tier === "referral_pro") referralPro++;
    else free++;
    if (String(u.last_date) === todayStr) { today += Number(u.daily_used) || 0; activeToday++; }
    if (Number(u.last_message_time) >= weekAgo) activeWeek++;
  }
  let paid = 0, sumToman = 0;
  try {
    const payments = await store.allPayments(cfg);
    paid = payments.length;
    sumToman = payments.reduce((a, p) => a + (Number(p.amount_rial) || 0), 0) / 10;
  } catch { /* پرداخت‌ها در دسترس نیستند */ }
  return {
    total: users.length, premium, referralPro, free,
    today, allMessages, activeToday, activeWeek, referrals, paid, sumToman,
    todayJalali: jalali.formatJalali(todayStr)
  };
}

// ---------- انتخاب گیرندگان پیام گروهی ----------
async function selectTargets(cfg, store, audience, count, chatIds) {
  let users = [];
  if (Array.isArray(chatIds) && chatIds.length) {
    users = chatIds.map(id => ({ chat_id: String(id) }));
  } else {
    users = await store.allUsers(cfg);
    const today = jalali.tehranDateStr(Date.now());
    if (audience === "free") users = users.filter(u => policies.resolveTier(u, today) === "free");
    else if (audience === "premium") users = users.filter(u => policies.resolveTier(u, today) !== "free");
    else if (audience === "inactive") {
      const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      users = users.filter(u => !u.last_message_time || Number(u.last_message_time) < weekAgo);
    } else if (audience === "last_n") {
      users = users.slice().sort((a, b) => (Number(b.last_message_time) || 0) - (Number(a.last_message_time) || 0));
    }
    // first_n و all: ترتیب ثبت‌نام
  }
  const n = Number(count) || 0;
  if (n > 0) users = users.slice(0, n);
  return users;
}

// ---------- ارسال گروهی دسته‌ای ----------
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

  const skip = Math.max(0, Number(opts.skip) || 0);
  const MAX_PER_RUN = 200;
  const batch = targets.slice(skip, skip + MAX_PER_RUN);
  let sent = 0, failed = 0;
  const errors = [];
  for (const u of batch) {
    try {
      const res = photoUrl
        ? await bale.sendPhoto(cfg, u.chat_id, photoUrl, text || undefined)
        : await bale.sendMessage(cfg, u.chat_id, text);
      if (res && res.ok) sent++;
      else { failed++; if (errors.length < 5) errors.push(String(u.chat_id) + ": " + ((res && (res.error || res.description)) || "نامشخص")); }
    } catch (e) {
      failed++;
      if (errors.length < 5) errors.push(String(u.chat_id) + ": " + e.message);
    }
    await sleep(60);
  }
  const nextSkip = skip + batch.length;
  return {
    ok: true, sent, failed,
    totalMatched: targets.length,
    processed: batch.length,
    nextSkip: nextSkip < targets.length ? nextSkip : null,
    remaining: Math.max(0, targets.length - nextSkip),
    errors
  };
}

// ---------- خلاصه کاربر ----------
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
  const { store, bale, selfheal } = deps();
  const needStore = () => { if (!store) throw new Error("ماژول دیتابیس در دسترس نیست"); };

  switch (action) {
    case "status": {
      const memory = store ? store.isMemoryMode(cfg) : true;
      return {
        ok: true,
        bot: { username: cfg.BOT_USERNAME, tokenSet: !!cfg.BALE_BOT_TOKEN },
        env: { missing: cfg.MISSING_ENV || [], memoryDb: memory },
        engines: (cfg.MODELS || []).map(m => ({ id: m.id, provider: m.provider, name: m.name })),
        settings: { freeDailyLimit: cfg.FREE_DAILY_LIMIT, referralProDays: cfg.REFERRAL_PRO_DAYS, plans: cfg.PLANS }
      };
    }
    case "stats": {
      needStore();
      return { ok: true, stats: await computeStats(cfg, store) };
    }
    case "db_ping": {
      needStore();
      try {
        const r = await store.ping(cfg);
        return { ok: true, ping: r, memoryMode: store.isMemoryMode(cfg) };
      } catch (e) {
        return { ok: false, error: "اتصال به GAS ناموفق: " + e.message, memoryMode: store.isMemoryMode(cfg) };
      }
    }
    case "db_repair": {
      needStore();
      const n = await store.repairDates(cfg);
      return { ok: true, repaired: n };
    }

    // ----- کاربران -----
    case "users": {
      needStore();
      let users = await store.allUsers(cfg);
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

    // ----- کانال‌های اسپانسر (API واقعی: getChannels / setChannels) -----
    case "channels_list": {
      needStore();
      return { ok: true, channels: await store.getChannels(cfg) };
    }
    case "channel_add": {
      needStore();
      if (!p.id || !p.name || !p.link) return { ok: false, error: "id و name و link لازم است" };
      const channels = await store.getChannels(cfg);
      if (channels.some(c => String(c.id) === String(p.id))) return { ok: false, error: "این کانال قبلاً ثبت شده" };
      channels.push({ id: String(p.id), name: String(p.name), link: String(p.link) });
      await store.setChannels(cfg, channels);
      return { ok: true };
    }
    case "channel_remove": {
      needStore();
      if (!p.id) return { ok: false, error: "id لازم است" };
      const channels = (await store.getChannels(cfg)).filter(c => String(c.id) !== String(p.id));
      await store.setChannels(cfg, channels);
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
    case "webhook_auto": {
      if (!selfheal) return { ok: false, error: "ماژول selfheal در دسترس نیست" };
      const r = await selfheal.ensureWebhook(cfg, p.host || process.env.VERCEL_PROJECT_PRODUCTION_URL || "");
      return r || { ok: false, error: "نتیجه‌ای برنگشت" };
    }

    default:
      return { ok: false, error: "اکشن ناشناخته: " + action };
  }
}

module.exports = { handleAction, selectTargets, userSummary, computeStats };
