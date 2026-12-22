// ============================================================
//  دیتابیس — کلاینت Google Apps Script Web App
//  همه داده‌ها در همان اسپردشیت ربات (گوگل شیت) باقی می‌مانند؛ این ماژول
//  از طریق یک API امن (توکن‌دار) با لایه GAS ارتباط می‌گیرد:
//      Vercel  →  GAS Web App (توکن‌دار)  →  Google Sheets
//  فایل لایه GAS: Bale_AI_Bot_Database_API.gs (راهنمای استقرار در README)
// ============================================================

// فراخوانی امن یک اکشن دیتابیس
async function dbCall(cfg, action, params) {
  const body = Object.assign({ token: cfg.GAS_WEBAPP_TOKEN || cfg.GAS_DB_TOKEN, action: action }, params || {});
  let res;
  try {
    res = await fetch(cfg.GAS_WEBAPP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch (e) {
    console.error(`[db] اتصال به دیتابیس ممکن نیست (${action}):`, e.message);
    throw new Error("db:" + action + ":connection failed");
  }
  // GAS ممکن است پاسخ HTML ریدایرکت بدهد (خروج از جلسه/تنظیمات دسترسی) → JSON نیست
  const raw = await res.text();
  let data;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    console.error(`[db] پاسخ غیر JSON از دیتابیس (${action}):`, raw.slice(0, 150));
    throw new Error("db:" + action + ":non-json response");
  }
  if (!data || data.ok !== true) {
    const err = (data && data.error) || "unknown db error";
    console.error(`[db] خطا در ${action}:`, err);
    throw new Error("db:" + action + ":" + err);
  }
  return data;
}

// ---------- کاربران ----------
async function getUser(cfg, chatId) {
  const r = await dbCall(cfg, "getUser", { chatId: String(chatId) });
  return r.user; // نرمال‌شده: همه تاریخ‌ها رشته استاندارد (بدون شیء Date)
}

async function saveUser(cfg, user) {
  const fields = {};
  for (const k in user) {
    if (k === "chat_id" || k.startsWith("_")) continue;
    fields[k] = user[k];
  }
  await dbCall(cfg, "saveUser", { chatId: String(user.chat_id), fields: fields });
}

// ساخت کاربر جدید (اگر وجود داشته باشد همان را برمی‌گرداند — ضد تکرار)
async function createUser(cfg, chatId, selectedModelId) {
  const r = await dbCall(cfg, "createUser", { chatId: String(chatId), selectedModelId: selectedModelId || "" });
  return r.user;
}

// یافتن دعوت‌کننده با کد دعوت (خودِ صاحب کد مستثنا می‌شود — ضد دعوت از خود)
async function findByInviteCode(cfg, code, excludeChatId) {
  const r = await dbCall(cfg, "findByInviteCode", { code: String(code), excludeChatId: String(excludeChatId) });
  return r.inviterId;
}

async function allUserIds(cfg) {
  const r = await dbCall(cfg, "allUserIds");
  return r.ids || [];
}

async function allUsers(cfg) {
  const r = await dbCall(cfg, "allUsers");
  return r.users || [];
}

// ---------- پرداخت‌ها ----------
async function addPayment(cfg, payment) {
  await dbCall(cfg, "addPayment", { payment: payment });
}

async function allPayments(cfg) {
  const r = await dbCall(cfg, "allPayments");
  return r.payments || [];
}

// ---------- کانال‌های اسپانسر ----------
// کش ۶۰ ثانیه‌ای برای کاهش فراخوانی دیتابیس (لیست کانال‌ها به‌ندرت تغییر می‌کند)
let channelsCache = { at: 0, data: null };
async function getChannels(cfg) {
  if (channelsCache.data && (Date.now() - channelsCache.at) < 60000) return channelsCache.data;
  const r = await dbCall(cfg, "getChannels");
  channelsCache = { at: Date.now(), data: r.channels || [] };
  return channelsCache.data;
}

async function setChannels(cfg, channels) {
  await dbCall(cfg, "saveChannels", { channels: channels });
  channelsCache = { at: 0, data: null }; // باطل کردن کش
}

// ---------- سلامت ----------
async function ping(cfg) {
  return dbCall(cfg, "ping");
}

// تعمیر سلول‌های تاریخ‌شده شیت (رفع باگ شمارنده — idempotent و بی‌خطر)
async function repairDates(cfg) {
  const r = await dbCall(cfg, "repairDates");
  return r.repaired || 0;
}

module.exports = { dbCall, getUser, saveUser, createUser, findByInviteCode, allUserIds, allUsers, addPayment, allPayments, getChannels, setChannels, ping, repairDates };
