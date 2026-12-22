// ============================================================
//  دیتابیس — کلاینت Google Apps Script Web App
//  همه داده‌ها در همان اسپردشیت ربات (گوگل شیت) باقی می‌مانند؛ این ماژول
//  از طریق یک API امن (توکن‌دار) با لایه GAS ارتباط می‌گیرد:
//      Vercel  →  GAS Web App (توکن‌دار)  →  Google Sheets
//  فایل لایه GAS: Bale_AI_Bot_Database_API.gs (راهنمای استقرار در README)
//
//  🛡️ ضد کرش: اگر GAS_WEBAPP_URL/GAS_DB_TOKEN تنظیم نشده باشد،
//  ماژول به «دیتابیس حافظه‌ای» (Map داخل همان instanceof لامبدا)
//  سوییچ می‌کند — ربات بدون هیچ دیتابیسی هم بالا می‌آید و کار می‌کند.
//  داده‌ها بعد از هر redeploy از بین می‌روند (بدون ماندگاری) و در
//  لاگ هشدار داده می‌شود. فقط «یک» instancia per container دارد.
// ============================================================

const policies = require("./policies");

// ---------- فول‌بک حافظه‌ای (وقتی GAS تنظیم نشده) ----------
const memoryDb = { users: new Map(), payments: [], channels: [] };
const memoryMode = (cfg) => !cfg.GAS_WEBAPP_URL || !cfg.GAS_DB_TOKEN;

function memGetUser(cfg, chatId) {
  if (!memoryDb.users.has(chatId)) {
    const u = policies.newUser(chatId, "", Date.now());
    memoryDb.users.set(chatId, u);
  }
  return Object.assign({}, memoryDb.users.get(chatId));
}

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
  if (memoryMode(cfg)) return memGetUser(cfg, chatId);
  const r = await dbCall(cfg, "getUser", { chatId: String(chatId) });
  return r.user; // نرمال‌شده: همه تاریخ‌ها رشته استاندارد (بدون شیء Date)
}

async function saveUser(cfg, user) {
  if (memoryMode(cfg)) { memoryDb.users.set(String(user.chat_id), Object.assign({}, user)); return { ok: true }; }
  const fields = {};
  for (const k in user) {
    if (k === "chat_id" || k.startsWith("_")) continue;
    fields[k] = user[k];
  }
  await dbCall(cfg, "saveUser", { chatId: String(user.chat_id), fields: fields });
}

// ساخت کاربر جدید (اگر وجود داشته باشد همان را برمی‌گرداند — ضد تکرار)
async function createUser(cfg, chatId, selectedModelId) {
  if (memoryMode(cfg)) return memGetUser(cfg, chatId);
  const r = await dbCall(cfg, "createUser", { chatId: String(chatId), selectedModelId: selectedModelId || "" });
  return r.user;
}

// یافتن دعوت‌کننده با کد دعوت (خودِ صاحب کد مستثنا می‌شود — ضد دعوت از خود)
async function findByInviteCode(cfg, code, excludeChatId) {
  if (memoryMode(cfg)) {
    for (const u of memoryDb.users.values()) {
      if (u.invite_code === String(code) && String(u.chat_id) !== String(excludeChatId)) return u.chat_id;
    }
    return null;
  }
  const r = await dbCall(cfg, "findByInviteCode", { code: String(code), excludeChatId: String(excludeChatId) });
  return r.inviterId;
}

async function allUserIds(cfg) {
  if (memoryMode(cfg)) return Array.from(memoryDb.users.keys());
  const r = await dbCall(cfg, "allUserIds");
  return r.ids || [];
}

async function allUsers(cfg) {
  if (memoryMode(cfg)) return Array.from(memoryDb.users.values());
  const r = await dbCall(cfg, "allUsers");
  return r.users || [];
}

// ---------- پرداخت‌ها ----------
async function addPayment(cfg, payment) {
  if (memoryMode(cfg)) { memoryDb.payments.push(payment); return { ok: true }; }
  await dbCall(cfg, "addPayment", { payment: payment });
}

async function allPayments(cfg) {
  if (memoryMode(cfg)) return memoryDb.payments;
  const r = await dbCall(cfg, "allPayments");
  return r.payments || [];
}

// ---------- کانال‌های اسپانسر ----------
// کش ۶۰ ثانیه‌ای برای کاهش فراخوانی دیتابیس (لیست کانال‌ها به‌ندرت تغییر می‌کند)
let channelsCache = { at: 0, data: null };
async function getChannels(cfg) {
  if (memoryMode(cfg)) return memoryDb.channels;
  if (channelsCache.data && (Date.now() - channelsCache.at) < 60000) return channelsCache.data;
  const r = await dbCall(cfg, "getChannels");
  channelsCache = { at: Date.now(), data: r.channels || [] };
  return channelsCache.data;
}

async function setChannels(cfg, channels) {
  if (memoryMode(cfg)) { memoryDb.channels = channels; return { ok: true }; }
  await dbCall(cfg, "saveChannels", { channels: channels });
  channelsCache = { at: 0, data: null }; // باطل کردن کش
}

// ---------- سلامت ----------
async function ping(cfg) {
  if (memoryMode(cfg)) {
    return { ok: true, mode: "memory", note: "GAS_WEBAPP_URL/GAS_DB_TOKEN تنظیم نشده — دیتابیس حافظه‌ای فعال است (غیرماندگار)" };
  }
  return dbCall(cfg, "ping");
}

// تعمیر سلول‌های تاریخ‌شده شیت (رفع باگ شمارنده — idempotent و بی‌خطر)
async function repairDates(cfg) {
  if (memoryMode(cfg)) return 0;
  const r = await dbCall(cfg, "repairDates");
  return r.repaired || 0;
}

// آیا دیتابیس واقعی (GAS) در دسترس است؟ — برای پیام‌های راهنمای شفاف به کاربر
function isMemoryMode(cfg) { return memoryMode(cfg); }

module.exports = { dbCall, getUser, saveUser, createUser, findByInviteCode, allUserIds, allUsers, addPayment, allPayments, getChannels, setChannels, ping, repairDates, isMemoryMode };
